/**
 * Read-only answers for AI Admin ("What buses run tomorrow?"). Kept apart from mutations: these never
 * create a command, never need confirmation, and are answered from current data by the backend — the data
 * is not sent to the language model.
 */
import {
  MESS_PRICING_MEALS,
  istWeekday,
  monthNumberToName,
  resolveMessPricingForDate,
  upcomingMessPricing,
  type AcademicEvent,
  type AiParamValue,
  type AiQueryName,
  type MessPricingConfig,
  type TemporaryMessUpdateDoc,
} from '@iitj1/types';
import {
  getCalendar,
  getErickshaw,
  getHealthCenter,
  getHolidays,
  getMessMenu,
  getNotices,
  getTemporaryMessUpdatesForDate,
  getTransportAlerts,
  listMessPricing,
} from '../../store';
import { previewTripsForDate } from '../transportExceptions';
import { calendarKeywords, formatShortDate, normalizeDate, rupees } from './normalize';

const MEAL = { breakfast: 'Breakfast', lunch: 'Lunch', snacks: 'Snacks', dinner: 'Dinner' } as const;

function messAnswer(c: MessPricingConfig, params: Record<string, AiParamValue>): string {
  type Diet = 'veg' | 'nonVeg';
  const diet: Diet | null = params.diet === 'veg' || params.diet === 'nonVeg' ? (params.diet as Diet) : null;
  const meal = typeof params.meal === 'string' && params.meal in MEAL ? (params.meal as keyof typeof MEAL) : null;
  const label = (d: Diet) => (d === 'veg' ? 'Veg' : 'Non-veg');
  const lines: string[] = [];
  if (params.plan !== 'pay_and_use') {
    const ds: Diet[] = diet ? [diet] : ['veg', 'nonVeg'];
    lines.push(`Regular plan (per day): ${ds.map((d) => `${label(d)} ${rupees(c.regular[d])}`).join(', ')} + ${c.regularGstPercent}% GST`);
  }
  if (params.plan !== 'regular') {
    const meals = meal ? [meal] : MESS_PRICING_MEALS;
    const ds: Diet[] = diet ? [diet] : ['veg', 'nonVeg'];
    lines.push(
      `Pay & Use${diet ? ` (${label(diet).toLowerCase()})` : ''}: ` +
        meals.map((m) => `${MEAL[m]} ${ds.map((d) => rupees(c.payAndUse[m][d])).join('/')}`).join(', '),
    );
  }
  return lines.join('\n');
}

const MENU_WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;
const MENU_MEALS = ['breakfast', 'lunch', 'snacks', 'dinner'] as const;
type MenuMeal = (typeof MENU_MEALS)[number];

/** The question's date, defaulting to today. */
function dateParam(params: Record<string, AiParamValue>, today: string) {
  return params.date !== undefined ? normalizeDate(params.date, today) : { ok: true as const, value: today };
}

const whenLabel = (date: string, today: string) => (date === today ? 'today' : formatShortDate(date));

function mealParam(params: Record<string, AiParamValue>): MenuMeal | null {
  const m = typeof params.meal === 'string' ? params.meal.toLowerCase().replace(/^snack$/, 'snacks') : '';
  return (MENU_MEALS as readonly string[]).includes(m) ? (m as MenuMeal) : null;
}

/** 'veg' | 'non-veg' | null (both), whatever spelling the interpreter used. */
function dietParam(params: Record<string, AiParamValue>): 'veg' | 'non-veg' | null {
  const d = typeof params.diet === 'string' ? params.diet.toLowerCase() : '';
  if (/non/.test(d)) return 'non-veg';
  if (/veg/.test(d)) return 'veg';
  return null;
}

function messUpdateLine(u: TemporaryMessUpdateDoc): string {
  const what =
    u.updateType === 'item_substitution'
      ? `${u.originalItem ?? 'an item'} replaced with ${u.replacementItem ?? 'another item'}`
      : u.updateType === 'item_unavailable'
        ? `${u.originalItem ?? 'an item'} unavailable`
        : u.updateType === 'special_menu'
          ? `special menu${u.specialItems?.length ? `: ${u.specialItems.join(', ')}` : ''}`
          : u.updateType === 'timing_change'
            ? `timing changed${u.newTiming?.label ? ` to ${u.newTiming.label}` : u.newTiming?.start ? ` to ${u.newTiming.start}–${u.newTiming.end ?? ''}` : ''}`
            : 'menu update';
  return `  ↳ Change (${u.diet === 'both' ? 'all' : u.diet}): ${what}`;
}

async function messMenuAnswer(params: Record<string, AiParamValue>, campusId: string, today: string): Promise<string> {
  const d = dateParam(params, today);
  if (!d.ok) return d.error;
  const [year, month] = d.value.split('-').map(Number);
  const weekday = MENU_WEEKDAYS[istWeekday(d.value)];
  const meals = mealParam(params) ? [mealParam(params)!] : [...MENU_MEALS];
  const diet = dietParam(params);
  const types: ('veg' | 'non-veg')[] = diet ? [diet] : ['veg', 'non-veg'];
  const updates = await getTemporaryMessUpdatesForDate(campusId, d.value);
  const lines: string[] = [`Mess menu for ${weekday}, ${whenLabel(d.value, today)}:`];
  for (const type of types) {
    const doc = await getMessMenu(campusId, type);
    const label = type === 'veg' ? 'Veg mess' : 'Non-veg mess';
    if (!doc) {
      lines.push(`${label}: no menu is published.`);
      continue;
    }
    if (doc.month !== month || doc.year !== year) {
      lines.push(`${label}: the published menu is for ${monthNumberToName(doc.month)} ${doc.year}, not ${monthNumberToName(month)} ${year}.`);
      continue;
    }
    const day = doc.days.find((x) => x.day === weekday);
    if (!day) {
      lines.push(`${label}: no menu for ${weekday}.`);
      continue;
    }
    lines.push(`${label}:`);
    for (const meal of meals) {
      const m = day.meals[meal];
      const items = [...new Set([...m.compulsoryItems, ...m.vegItems, ...m.nonVegItems])];
      lines.push(`• ${MEAL[meal]}: ${items.length ? items.join(', ') : '—'}`);
      for (const u of updates.filter((x) => x.meal === meal && (x.diet === 'both' || x.diet === type))) lines.push(messUpdateLine(u));
    }
  }
  return lines.join('\n');
}

async function healthCenterAnswer(params: Record<string, AiParamValue>, campusId: string, today: string): Promise<string> {
  const d = dateParam(params, today);
  if (!d.ok) return d.error;
  const doc = await getHealthCenter(campusId);
  if (!doc) return 'Health Center details are not set up yet.';
  const day = doc.doctorSchedules.find((s) => s.date === d.value);
  const reception = doc.contacts.find((c) => /reception/i.test(c.label)) ?? doc.contacts[0];
  const contact = reception ? `${reception.label}: ${reception.phone}` : null;
  if (!day || (!day.regularDoctors.length && !day.visitingSpecialists.length)) {
    const latest = doc.doctorSchedules.map((s) => s.date).sort().at(-1);
    return [
      `There is no PHC duty roster for ${whenLabel(d.value, today)}.`,
      latest ? `The latest roster is for ${formatShortDate(latest)}${doc.lastSyncedAt ? ` (last synced ${formatShortDate(doc.lastSyncedAt.slice(0, 10))})` : ''}.` : 'No roster has been synced yet.',
      ...(contact ? [contact] : []),
    ].join('\n');
  }
  const lines = [`PHC doctors on ${day.day}, ${whenLabel(d.value, today)}:`];
  for (const r of day.regularDoctors) lines.push(`• ${r.doctorName} — ${r.shift} (${r.timing}), ${r.room}`);
  if (day.visitingSpecialists.length) {
    lines.push('Visiting specialists:');
    for (const v of day.visitingSpecialists) {
      lines.push(`• ${v.specialty}${v.doctorName ? ` — ${v.doctorName}` : ''}${v.timing ? ` (${v.timing})` : ''}${v.room ? `, ${v.room}` : ''}`);
    }
  }
  if (contact) lines.push(contact);
  return lines.join('\n');
}

function eventLine(e: AcademicEvent): string {
  const dates = e.startDate === e.endDate ? formatShortDate(e.startDate) : `${formatShortDate(e.startDate)} – ${formatShortDate(e.endDate)}`;
  const kind = e.displayType ?? e.type.toUpperCase();
  return `• ${e.title} — ${dates} (${kind.replace('_', '/')})${e.tentative ? ' · tentative' : ''}`;
}

async function calendarAnswer(params: Record<string, AiParamValue>, campusId: string, today: string): Promise<string> {
  const events = ((await getCalendar(campusId))?.events ?? []).slice().sort((a, b) => a.startDate.localeCompare(b.startDate));
  if (!events.length) return 'The academic calendar has no events yet.';
  const about = typeof params.about === 'string' ? calendarKeywords(params.about) : [];
  if (about.length) {
    const hits = events.filter((e) => about.every((w) => `${e.title} ${e.sourceText ?? ''}`.toLowerCase().includes(w)));
    if (!hits.length) return `I couldn't find “${String(params.about).slice(0, 60)}” in the academic calendar.`;
    const upcoming = hits.filter((e) => e.endDate >= today);
    const list = upcoming.length ? upcoming : hits.slice(-3);
    return [upcoming.length ? 'From the academic calendar:' : 'From the academic calendar (already past):', ...list.slice(0, 8).map(eventLine)].join('\n');
  }
  if (params.date !== undefined) {
    const d = normalizeDate(params.date, today);
    if (!d.ok) return d.error;
    const on = events.filter((e) => e.startDate <= d.value && e.endDate >= d.value);
    if (!on.length) return `Nothing is on the academic calendar for ${whenLabel(d.value, today)}.`;
    return [`On the academic calendar for ${whenLabel(d.value, today)}:`, ...on.map(eventLine)].join('\n');
  }
  const next = events.filter((e) => e.endDate >= today).slice(0, 8);
  if (!next.length) return 'There are no upcoming events on the academic calendar.';
  return ['Coming up on the academic calendar:', ...next.map(eventLine)].join('\n');
}

async function erickshawAnswer(campusId: string): Promise<string> {
  const doc = await getErickshaw(campusId);
  if (!doc) return 'E-rickshaw details are not set up yet.';
  const lines = [`${doc.service.name} — ${doc.service.operatingHours}`];
  if (doc.fares.length) lines.push('Fares:', ...doc.fares.map((f) => `• ${f.route}: ${rupees(f.price)}${f.description ? ` (${f.description})` : ''}`));
  if (doc.drivers.length) lines.push(`Drivers (${doc.drivers.length}):`, ...doc.drivers.slice(0, 10).map((x) => `• ${x.name} — ${x.phone}`));
  return lines.join('\n');
}

export async function answerQuery(query: AiQueryName, params: Record<string, AiParamValue>, campusId: string, today: string): Promise<string> {
  switch (query) {
    case 'mess_pricing': {
      const all = await listMessPricing(campusId);
      const current = resolveMessPricingForDate(all, today);
      if (!current) return 'No mess prices are in effect today.';
      const upcoming = upcomingMessPricing(all, today);
      return [
        `Current mess prices (from ${formatShortDate(current.effectiveFrom)}):`,
        messAnswer(current, params),
        ...(upcoming.length ? [`Scheduled: new prices from ${upcoming.map((u) => formatShortDate(u.effectiveFrom)).join(', ')}.`] : []),
      ].join('\n');
    }
    case 'buses': {
      const d = params.date !== undefined ? normalizeDate(params.date, today) : { ok: true as const, value: today };
      if (!d.ok) return d.error;
      const day = await previewTripsForDate(campusId, d.value);
      const bus = typeof params.route === 'string' ? (/(\d+)/.exec(params.route)?.[1] ?? null) : null;
      const trips = bus ? day.trips.filter((t) => t.bus.replace(/\D/g, '') === bus) : day.trips;
      const when = d.value === today ? 'today' : formatShortDate(d.value);
      if (!trips.length) return `No buses ${bus ? `for that route ` : ''}${when}.`;
      const head = day.source === 'exception' ? `Buses ${when} (special schedule in effect):` : `Buses ${when}:`;
      const line = (t: (typeof trips)[number]) =>
        `${t.bus} ${t.startTime} ${t.from} → ${t.to}${t.serviceStatus === 'cancelled' ? ' — CANCELLED' : t.serviceStatus === 'modified' ? ' (changed)' : ''}`;
      return [head, ...trips.map(line)].join('\n');
    }
    case 'notices': {
      const notices = await getNotices(campusId);
      if (!notices.length) return 'There are no active notices right now.';
      return [`Active notices (${notices.length}):`, ...notices.slice(0, 10).map((n) => `• ${n.title} — until ${formatShortDate(new Date(n.expiryDate).toISOString().slice(0, 10))}`)].join('\n');
    }
    case 'holidays': {
      const list = ((await getHolidays(campusId))?.holidays ?? []).filter((h) => h.isActive && h.date >= today).sort((a, b) => a.date.localeCompare(b.date));
      if (!list.length) return 'No upcoming institute holidays are set.';
      return ['Upcoming holidays:', ...list.slice(0, 10).map((h) => `• ${h.name} — ${formatShortDate(h.date)}`)].join('\n');
    }
    case 'transport_alerts': {
      const alerts = ((await getTransportAlerts(campusId))?.alerts ?? []).filter((a) => a.isActive);
      if (!alerts.length) return 'There are no active transport alerts right now.';
      return [`Active transport alerts (${alerts.length}):`, ...alerts.slice(0, 10).map((a) => `• ${a.title} — ${a.message}`)].join('\n');
    }
    case 'mess_menu':
      return messMenuAnswer(params, campusId, today);
    case 'health_center':
      return healthCenterAnswer(params, campusId, today);
    case 'calendar':
      return calendarAnswer(params, campusId, today);
    case 'erickshaw':
      return erickshawAnswer(campusId);
  }
}
