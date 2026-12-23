/**
 * Academic calendar events (what students see on the Academic Calendar screen).
 *
 * These only change calendar entries. They never touch the bus timetable — an institute holiday that
 * should switch buses to the holiday timetable is a separate `create_holiday` command.
 */
import { randomUUID } from 'node:crypto';
import type { AcademicDisplayType, AcademicEvent } from '@iitj1/types';
import { getCalendar, getMeta, putCalendar } from '../../../store';
import type { CalendarDoc } from '../../../types';
import { calendarKeywords, formatShortDate, normalizeDate } from '../normalize';
import { ActionError, emptyResolution, str, type ActionContext, type ActionDefinition, type FieldSpec, type Params, type Resolution } from './types';

const TYPES: Record<string, RegExp> = {
  EXAM: /^(exams?|examination|test|quiz|mid-?sem|end-?sem|midterm|finals?)$/,
  DEADLINE: /^(deadline|last date|due date|submission)$/,
  HOLIDAY: /^(holiday|off|leave)$/,
  BREAK: /^(break|vacation|recess)$/,
  ORIENTATION: /^(orientation|induction)$/,
  ADMINISTRATIVE: /^(administrative|admin|registration|office)$/,
  ACADEMIC: /^(academic|classes|class|teaching|semester)$/,
  EVENT: /^(event|fest|festival|function|talk|workshop|ceremony|convocation|celebration)$/,
};
const TYPE_LABELS: Record<string, string> = {
  EVENT: 'Event',
  EXAM: 'Exam',
  DEADLINE: 'Deadline',
  HOLIDAY: 'Holiday',
  BREAK: 'Break',
  ORIENTATION: 'Orientation',
  ADMINISTRATIVE: 'Administrative',
  ACADEMIC: 'Academic',
};

/** The vocabulary older app versions read from `type` (same mapping as the PDF import). */
function legacyType(t: AcademicDisplayType): string {
  return t === 'HOLIDAY' ? 'holiday' : t === 'EXAM' ? 'exam' : t === 'EVENT' ? 'event' : 'academic';
}

const eventKey = (e: AcademicEvent) => e.id ?? `${e.startDate}|${e.title}`;

function dateRange(start: string, end: string): string {
  return start === end ? formatShortDate(start) : `${formatShortDate(start)} – ${formatShortDate(end)}`;
}

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

function shift(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const typeLabel = (e: AcademicEvent) => TYPE_LABELS[e.displayType ?? ''] ?? e.type.replace(/^./, (c) => c.toUpperCase());

/** Events from the official PDF can be re-imported later; say so before an admin edits one. */
function importedWarning(e: AcademicEvent): string[] {
  return e.sources?.length ? ['This event comes from the official calendar PDF. A later re-import of the PDF may undo this change.'] : [];
}

async function loadCalendar(campusId: string): Promise<CalendarDoc> {
  const cal = await getCalendar(campusId);
  if (!cal) throw new ActionError('The academic calendar is not set up yet. Import it on the Calendar page first.');
  return cal;
}

/** Writes the calendar with the version read just now, so a concurrent edit on the Calendar page is not overwritten. */
async function save(next: CalendarDoc, ctx: ActionContext, action: string, summary: string): Promise<void> {
  const expected = (await getMeta(ctx.campusId)).versions.calendar;
  await putCalendar(next, ctx.admin.email, expected, { action, summary });
}

async function resolveEvent(p: Params, ctx: ActionContext, r: Resolution): Promise<AcademicEvent | null> {
  const ref = str(p.event);
  const events = ((await getCalendar(ctx.campusId))?.events ?? []).slice().sort((a, b) => a.startDate.localeCompare(b.startDate));
  const opts = (list: AcademicEvent[]) => list.slice(0, 6).map((e) => ({ label: `${e.title} · ${dateRange(e.startDate, e.endDate)}`, value: eventKey(e) }));
  const upcomingAll = events.filter((e) => e.endDate >= ctx.today);
  if (!ref) {
    r.options.event = opts(upcomingAll);
    return null;
  }
  const byKey = events.find((e) => eventKey(e) === ref);
  if (byKey) {
    r.entities.push({ field: 'event', kind: 'calendar_event', id: eventKey(byKey), label: `${byKey.title} (${dateRange(byKey.startDate, byKey.endDate)})`, source: 'Academic calendar' });
    return byKey;
  }
  const asDate = normalizeDate(ref, ctx.today);
  const words = calendarKeywords(ref);
  const matches = events.filter(
    (e) => (asDate.ok && e.startDate <= asDate.value && e.endDate >= asDate.value) || (words.length > 0 && words.every((w) => e.title.toLowerCase().includes(w))),
  );
  // Prefer events that are not over yet when a title repeats across terms.
  const upcoming = matches.filter((e) => e.endDate >= ctx.today);
  const list = upcoming.length ? upcoming : matches;
  if (list.length === 1) {
    r.params.event = eventKey(list[0]);
    r.entities.push({ field: 'event', kind: 'calendar_event', id: eventKey(list[0]), label: `${list[0].title} (${dateRange(list[0].startDate, list[0].endDate)})`, source: 'Academic calendar' });
    return list[0];
  }
  if (list.length > 1) {
    delete r.params.event;
    r.questions.event = `I found ${list.length} matching calendar events. Which one?`;
    r.options.event = opts(list);
  } else {
    r.fieldErrors.event = `I couldn't find a calendar event matching “${ref.slice(0, 60)}”.`;
    r.options.event = opts(upcomingAll);
  }
  return null;
}

const titleField: FieldSpec = { name: 'title', label: 'Title', describe: 'Event title as students should see it', kind: 'text', max: 200, question: 'What is the event called?' };
const typeField: FieldSpec = {
  name: 'type',
  label: 'Type',
  describe: 'event | exam | deadline | holiday | break | orientation | administrative | academic',
  kind: 'enum',
  enumValues: TYPES,
  enumLabels: TYPE_LABELS,
  question: 'What kind of entry is it?',
};
/** New start/end for an edit: moving the start keeps the event's length unless a new end is given. */
function nextDates(p: Params, e: AcademicEvent): { start: string; end: string } {
  const start = str(p.date) ?? e.startDate;
  const end = str(p.endDate) ?? (p.date !== undefined ? shift(start, daysBetween(e.startDate, e.endDate)) : e.endDate);
  return { start, end };
}

const eventRef: FieldSpec = { name: 'event', label: 'Event', describe: 'Which existing calendar event (words from its title, or its date)', kind: 'ref', max: 200, required: true, question: 'Which calendar event do you mean?' };

export const createCalendarEventAction: ActionDefinition = {
  name: 'create_calendar_event',
  fields: [
    { ...titleField, required: true },
    { name: 'date', label: 'Date', describe: 'First day of the event', kind: 'date', required: true, question: 'On which date is it?' },
    { name: 'endDate', label: 'Ends', describe: 'Last day, only for events longer than one day', kind: 'date', question: 'On which date does it end?' },
    typeField,
  ],
  defaults: (p) => ({ type: 'EVENT', ...(p.date !== undefined ? { endDate: p.date } : {}) }),
  resolve: async (p) => emptyResolution(p),
  validate: async (p, _r, ctx) => {
    if (String(p.endDate) < String(p.date)) return [{ field: 'endDate', message: 'The end date is before the start date.' }];
    if (String(p.endDate) < ctx.today) return [{ field: 'date', message: 'That date has already passed.' }];
    if (daysBetween(String(p.date), String(p.endDate)) > 180) return [{ field: 'endDate', message: 'An event can be at most 180 days long.' }];
    const cal = await getCalendar(ctx.campusId);
    if (!cal) return [{ message: 'The academic calendar is not set up yet. Import it on the Calendar page first.' }];
    const title = String(p.title).toLowerCase();
    const dup = cal.events.find((e) => e.title.toLowerCase() === title && e.startDate === p.date);
    if (dup) return [{ message: `“${dup.title}” is already on the calendar for ${formatShortDate(dup.startDate)}.` }];
    return [];
  },
  preview: async (p) => {
    const type = String(p.type);
    return {
      title: 'Add calendar event',
      subtitle: `${p.title} · ${dateRange(String(p.date), String(p.endDate))}`,
      rows: [
        { label: 'Title', value: String(p.title) },
        { label: 'Dates', value: dateRange(String(p.date), String(p.endDate)) },
        { label: 'Type', value: TYPE_LABELS[type] ?? type },
        { label: 'Shown in', value: 'Academic Calendar in the app' },
      ],
      warnings:
        type === 'HOLIDAY'
          ? ['This only adds a calendar entry. Buses keep their normal timetable — to make it an institute holiday, say “add … as a holiday”.']
          : [],
      notification: 'No',
    };
  },
  execute: async (p, _r, ctx) => {
    const cal = await loadCalendar(ctx.campusId);
    const displayType = String(p.type) as AcademicDisplayType;
    const event: AcademicEvent = {
      id: `admin:${randomUUID()}`,
      title: String(p.title),
      type: legacyType(displayType),
      displayType,
      startDate: String(p.date),
      endDate: String(p.endDate),
      ...(cal.academicYear ? { academicYear: cal.academicYear } : {}),
    };
    const events = [...cal.events, event].sort((a, b) => a.startDate.localeCompare(b.startDate));
    const summary = `Added calendar event “${event.title}” (${dateRange(event.startDate, event.endDate)})`;
    await save({ ...cal, events }, ctx, 'calendar.event.create', summary);
    return { summary, message: `Done — “${event.title}” is on the academic calendar for ${dateRange(event.startDate, event.endDate)}.` };
  },
};

export const updateCalendarEventAction: ActionDefinition = {
  name: 'update_calendar_event',
  fields: [
    eventRef,
    { ...titleField, label: 'New title', question: 'What should it be called?' },
    { name: 'date', label: 'New date', describe: 'New first day (the event keeps its length unless endDate is given)', kind: 'date', question: 'What is the new date?' },
    { name: 'endDate', label: 'New end date', describe: 'New last day', kind: 'date', question: 'What is the new end date?' },
    typeField,
  ],
  resolve: async (p, ctx) => {
    const r = emptyResolution(p);
    const e = await resolveEvent(p, ctx, r);
    if (e) {
      r.data.event = e;
      if (p.title === undefined && p.date === undefined && p.endDate === undefined && p.type === undefined) {
        r.extraMissing = { field: 'date', question: `What should I change for “${e.title}” — move it to another date, rename it, or change its type?` };
      }
    }
    return r;
  },
  validate: async (p, r, ctx) => {
    const e = r.data.event as AcademicEvent;
    const { start, end } = nextDates(p, e);
    if (end < start) return [{ field: 'endDate', message: 'The end date is before the start date.' }];
    if (p.date !== undefined && end < ctx.today) return [{ field: 'date', message: 'That date has already passed.' }];
    if (daysBetween(start, end) > 180) return [{ field: 'endDate', message: 'An event can be at most 180 days long.' }];
    const unchanged =
      start === e.startDate && end === e.endDate && (str(p.title) ?? e.title) === e.title && (p.type === undefined || p.type === e.displayType);
    if (unchanged) return [{ message: 'That would not change anything.' }];
    return [];
  },
  preview: async (p, r) => {
    const e = r.data.event as AcademicEvent;
    const { start, end } = nextDates(p, e);
    const rows: { label: string; value: string; before?: string }[] = [{ label: 'Event', value: `${e.title} · ${dateRange(e.startDate, e.endDate)}` }];
    if (p.title !== undefined) rows.push({ label: 'Title', before: e.title, value: String(p.title) });
    if (start !== e.startDate || end !== e.endDate) rows.push({ label: 'Dates', before: dateRange(e.startDate, e.endDate), value: dateRange(start, end) });
    if (p.type !== undefined) rows.push({ label: 'Type', before: typeLabel(e), value: TYPE_LABELS[String(p.type)] ?? String(p.type) });
    return { title: 'Edit calendar event', rows, warnings: importedWarning(e), notification: 'No' };
  },
  execute: async (p, r, ctx) => {
    const e = r.data.event as AcademicEvent;
    const { start, end } = nextDates(p, e);
    const cal = await loadCalendar(ctx.campusId);
    const idx = cal.events.findIndex((x) => eventKey(x) === eventKey(e));
    if (idx < 0) throw new ActionError('That calendar event no longer exists.');
    const current = cal.events[idx];
    const displayType = p.type !== undefined ? (String(p.type) as AcademicDisplayType) : current.displayType;
    const updated: AcademicEvent = {
      ...current,
      title: str(p.title) ?? current.title,
      startDate: start,
      endDate: end,
      ...(displayType ? { displayType, type: p.type !== undefined ? legacyType(displayType) : current.type } : {}),
    };
    const events = cal.events.map((x, i) => (i === idx ? updated : x)).sort((a, b) => a.startDate.localeCompare(b.startDate));
    const summary = `Edited calendar event “${updated.title}” (${dateRange(start, end)})`;
    await save({ ...cal, events }, ctx, 'calendar.event.update', summary);
    return { summary, message: `Done — “${updated.title}” is updated.` };
  },
};

export const removeCalendarEventAction: ActionDefinition = {
  name: 'remove_calendar_event',
  fields: [eventRef],
  resolve: async (p, ctx) => {
    const r = emptyResolution(p);
    const e = await resolveEvent(p, ctx, r);
    if (e) r.data.event = e;
    return r;
  },
  validate: async () => [],
  preview: async (_p, r) => {
    const e = r.data.event as AcademicEvent;
    return {
      title: 'Remove calendar event',
      subtitle: `${e.title} · ${dateRange(e.startDate, e.endDate)}`,
      rows: [{ label: 'Type', value: typeLabel(e) }],
      warnings: ['Students will no longer see this event on the Academic Calendar.', ...importedWarning(e)],
      notification: 'No',
    };
  },
  execute: async (_p, r, ctx) => {
    const e = r.data.event as AcademicEvent;
    const cal = await loadCalendar(ctx.campusId);
    const events = cal.events.filter((x) => eventKey(x) !== eventKey(e));
    if (events.length === cal.events.length) throw new ActionError('That calendar event no longer exists.');
    const summary = `Removed calendar event “${e.title}” (${dateRange(e.startDate, e.endDate)})`;
    await save({ ...cal, events }, ctx, 'calendar.event.remove', summary);
    return { summary, message: `Done — “${e.title}” is removed from the academic calendar.` };
  },
};
