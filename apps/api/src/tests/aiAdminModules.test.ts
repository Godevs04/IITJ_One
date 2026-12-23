/**
 * AI Admin — the newer modules: read-only answers (mess menu, PHC doctors, academic calendar, e-rickshaw)
 * and the calendar-event and e-rickshaw-fare actions. Isolated like aiAdmin.test.ts: in-process API, in-memory
 * store, rule-based interpreter. Nothing here can touch production data or send a notification.
 */
import './helpers/isolatedEnv';
import { test, before, after } from 'node:test';
import * as assert from 'node:assert';
import { istDateKey, type AiSessionView } from '@iitj1/types';
import { startInProcessApi, type InProcessApi } from './helpers/inProcessApi';
import { getFallbackState } from '../store/fallback';
import { getAuditLog, getCalendar, getErickshaw } from '../store';
import { addDays } from '../services/ai/normalize';

let api: InProcessApi;
let superToken = '';
const today = istDateKey();
const tomorrow = addDays(today, 1);
const nextWeek = addDays(today, 7);

type Json = Record<string, any>;
async function call(method: string, path: string, body?: unknown, token = superToken): Promise<{ status: number; json: Json }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${api.base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, json: ((await res.json().catch(() => ({}))) as Json) ?? {} };
}

async function newSession(): Promise<string> {
  const res = await call('POST', '/admin/ai/sessions', { campusId: 'iitj' });
  assert.strictEqual(res.status, 201, JSON.stringify(res.json));
  return res.json.session.sessionId;
}

async function say(sessionId: string, text: string): Promise<AiSessionView> {
  const res = await call('POST', `/admin/ai/sessions/${sessionId}/messages`, { text });
  assert.strictEqual(res.status, 200, JSON.stringify(res.json));
  return res.json.session as AiSessionView;
}

async function pick(sessionId: string, field: string, value: string): Promise<AiSessionView> {
  const res = await call('POST', `/admin/ai/sessions/${sessionId}/messages`, { select: { field, value } });
  assert.strictEqual(res.status, 200, JSON.stringify(res.json));
  return res.json.session as AiSessionView;
}

const lastReply = (v: AiSessionView) => v.messages[v.messages.length - 1];
const confirm = (commandId: string, previewToken: string) => call('POST', `/admin/ai/commands/${commandId}/confirm`, { previewToken });

/** "2026-12-24" → "24 Dec" — the way an admin would type it. */
function spoken(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

before(async () => {
  api = await startInProcessApi();
  superToken = await api.adminToken('superadmin');
  const s = getFallbackState();
  const [year, month] = today.split('-').map(Number);
  // Make the published menus cover this month so "what's for dinner" has an answer.
  for (const menu of [s.messMenuVeg, s.messMenuNonVeg]) {
    if (!menu) continue;
    menu.month = month;
    menu.year = year;
  }
  s.healthCenter.doctorSchedules = [
    {
      date: today,
      day: 'Today',
      regularDoctors: [{ doctorName: 'Dr. Test Morning', room: 'Room 1', timing: '9 AM – 1 PM', shift: 'Morning' }],
      visitingSpecialists: [{ specialty: 'ENT', doctorName: 'Dr. Ear', timing: '10 AM – 12 PM' }],
    },
  ];
  s.erickshaw.fares = [
    { route: 'Campus to Paota', price: 40 },
    { route: 'Campus to Railway Station', price: 120 },
  ];
  s.calendar.events.push({ id: 'test:techfest', title: 'Test Tech Fest', type: 'event', displayType: 'EVENT', startDate: nextWeek, endDate: addDays(nextWeek, 2) });
});

after(async () => {
  await api.close();
});

// ─── Read-only answers ────────────────────────────────────────────────────────

test('query: the mess menu for a meal is answered from the published menu, without creating a command', async () => {
  const s = await newSession();
  const v = await say(s, "What's for dinner today?");
  const reply = lastReply(v);
  assert.strictEqual(reply.kind, 'answer', reply.text);
  assert.match(reply.text, /Mess menu for/);
  assert.match(reply.text, /Dinner:/);
  assert.doesNotMatch(reply.text, /Breakfast:/, 'only the meal asked about');
  assert.strictEqual(v.activeCommand, null);
});

test('query: PHC doctors on duty today, and a clear answer when there is no roster', async () => {
  const s = await newSession();
  const todayReply = lastReply(await say(s, 'Which doctors are at the PHC today?'));
  assert.strictEqual(todayReply.kind, 'answer');
  assert.match(todayReply.text, /Dr\. Test Morning/);
  assert.match(todayReply.text, /ENT/);
  const noRoster = lastReply(await say(s, 'Who is on duty at the health center tomorrow?'));
  assert.match(noRoster.text, /no PHC duty roster/i);
});

test('query: academic calendar by name and by date', async () => {
  const s = await newSession();
  const byName = lastReply(await say(s, 'When is the test tech fest?'));
  assert.strictEqual(byName.kind, 'answer');
  assert.match(byName.text, /Test Tech Fest/);
  const byDate = lastReply(await say(s, `What events are on the calendar on ${spoken(addDays(nextWeek, 1))}?`));
  assert.match(byDate.text, /Test Tech Fest/, 'a multi-day event covers its middle day');
});

test('query: everyday exam names find the calendar’s own wording (end sem → Major, mid sem → Minor)', async () => {
  const cal = getFallbackState().calendar;
  cal.events.push(
    { id: 'test:major', title: 'Major Semester Examination', type: 'exam', displayType: 'EXAM', startDate: addDays(today, 40), endDate: addDays(today, 47) },
    { id: 'test:minor', title: 'Minor Examination', type: 'exam', displayType: 'EXAM', startDate: addDays(today, 20), endDate: addDays(today, 25) },
  );
  const s = await newSession();
  const endSem = lastReply(await say(s, 'When is the end semester exam?'));
  assert.match(endSem.text, /Major Semester Examination/);
  assert.doesNotMatch(endSem.text, /Minor Examination/);
  const midSem = lastReply(await say(s, 'When are the mid-sem exams?'));
  assert.match(midSem.text, /Minor Examination/);
});

test('query: e-rickshaw fares', async () => {
  const s = await newSession();
  const reply = lastReply(await say(s, 'What are the e-rickshaw fares?'));
  assert.strictEqual(reply.kind, 'answer');
  assert.match(reply.text, /Campus to Paota: ₹40/);
});

// ─── Calendar events ──────────────────────────────────────────────────────────

test('calendar: add an event with a date range → preview → confirm writes the calendar and the audit log', async () => {
  const s = await newSession();
  const v = await say(s, `Add Robotics Workshop to the calendar from ${spoken(tomorrow)} to ${spoken(addDays(tomorrow, 1))}`);
  const cmd = v.activeCommand!;
  assert.strictEqual(cmd.action, 'create_calendar_event');
  assert.strictEqual(cmd.status, 'awaiting_confirmation', JSON.stringify(cmd.question));
  assert.strictEqual(cmd.preview?.risk, 'medium');
  assert.ok(cmd.preview?.rows.some((r) => r.label === 'Type' && r.value === 'Event'));

  const before = (await getCalendar('iitj'))!.events.length;
  const res = await confirm(cmd.commandId, cmd.previewToken!);
  assert.strictEqual(res.status, 200, JSON.stringify(res.json));
  const events = (await getCalendar('iitj'))!.events;
  assert.strictEqual(events.length, before + 1);
  const added = events.find((e) => e.title === 'Robotics Workshop')!;
  assert.deepStrictEqual([added.startDate, added.endDate, added.type, added.displayType], [tomorrow, addDays(tomorrow, 1), 'event', 'EVENT']);
  assert.ok(added.id?.startsWith('admin:'));
  const audit = await getAuditLog(1, 50);
  assert.ok(audit.items.some((a: any) => a.action === 'calendar.event.create'), 'audit entry written');
});

test('calendar: adding the same event twice is refused', async () => {
  const s = await newSession();
  const v = await say(s, `Add Test Tech Fest to the calendar on ${spoken(nextWeek)}`);
  assert.notStrictEqual(v.activeCommand?.status, 'awaiting_confirmation');
  assert.match(v.messages.map((m) => m.text).join('\n'), /already on the calendar/);
});

test('calendar: moving an event keeps its length; renaming changes only the title', async () => {
  const s = await newSession();
  const target = addDays(nextWeek, 10);
  const v = await say(s, `Move Test Tech Fest to ${spoken(target)}`);
  const cmd = v.activeCommand!;
  assert.strictEqual(cmd.action, 'update_calendar_event');
  assert.strictEqual(cmd.status, 'awaiting_confirmation', JSON.stringify(cmd.question));
  const datesRow = cmd.preview!.rows.find((r) => r.label === 'Dates')!;
  assert.ok(datesRow.before && datesRow.value, 'shows before → after');
  assert.strictEqual((await confirm(cmd.commandId, cmd.previewToken!)).status, 200);
  const moved = (await getCalendar('iitj'))!.events.find((e) => e.id === 'test:techfest')!;
  assert.deepStrictEqual([moved.startDate, moved.endDate], [target, addDays(target, 2)]);

  const r = (await say(await newSession(), 'Rename Test Tech Fest to Prometeo Test')).activeCommand!;
  assert.strictEqual(r.status, 'awaiting_confirmation');
  assert.strictEqual((await confirm(r.commandId, r.previewToken!)).status, 200);
  const renamed = (await getCalendar('iitj'))!.events.find((e) => e.id === 'test:techfest')!;
  assert.deepStrictEqual([renamed.title, renamed.startDate], ['Prometeo Test', target]);
});

test('calendar: an ambiguous reference asks which event; removing is high risk and needs the Confirm button', async () => {
  const cal = getFallbackState().calendar;
  cal.events.push(
    { id: 'test:quiz-a', title: 'Ambiguity Quiz A', type: 'exam', displayType: 'EXAM', startDate: tomorrow, endDate: tomorrow },
    { id: 'test:quiz-b', title: 'Ambiguity Quiz B', type: 'exam', displayType: 'EXAM', startDate: nextWeek, endDate: nextWeek },
  );
  const s = await newSession();
  let v = await say(s, 'Remove Ambiguity Quiz from the calendar');
  assert.strictEqual(v.activeCommand?.question?.field, 'event');
  assert.strictEqual(lastReply(v).options?.length, 2);
  v = await pick(s, 'event', 'test:quiz-b');
  const cmd = v.activeCommand!;
  assert.strictEqual(cmd.status, 'awaiting_confirmation');
  assert.strictEqual(cmd.preview?.risk, 'high');

  // A typed "yes" never executes a high-risk command.
  await say(s, 'yes');
  assert.ok((await getCalendar('iitj'))!.events.some((e) => e.id === 'test:quiz-b'), 'not removed by a typed yes');
  const fresh = (await call('GET', `/admin/ai/sessions/${s}`)).json.session.activeCommand;
  assert.strictEqual((await confirm(fresh.commandId, fresh.previewToken)).status, 200);
  const events = (await getCalendar('iitj'))!.events;
  assert.ok(!events.some((e) => e.id === 'test:quiz-b'));
  assert.ok(events.some((e) => e.id === 'test:quiz-a'), 'the other one is untouched');
});

// ─── E-rickshaw fares ─────────────────────────────────────────────────────────

test('e-rickshaw: change a fare → preview shows before/after → confirm saves only that fare', async () => {
  const s = await newSession();
  const v = await say(s, 'Change the e-rickshaw fare for Paota to ₹50');
  const cmd = v.activeCommand!;
  assert.strictEqual(cmd.action, 'update_erickshaw_fare');
  assert.strictEqual(cmd.status, 'awaiting_confirmation', JSON.stringify(cmd.question));
  const fareRow = cmd.preview!.rows.find((r) => r.label === 'Fare')!;
  assert.deepStrictEqual([fareRow.before, fareRow.value], ['₹40', '₹50']);
  assert.strictEqual((await confirm(cmd.commandId, cmd.previewToken!)).status, 200);
  const fares = (await getErickshaw('iitj'))!.fares;
  assert.deepStrictEqual(fares.map((f) => f.price), [50, 120]);
});

test('e-rickshaw: an unknown route offers the real ones; the same price is refused', async () => {
  const s = await newSession();
  let v = await say(s, 'Change the e-rickshaw fare for Mars to ₹30');
  assert.strictEqual(v.activeCommand?.question?.field, 'route');
  assert.match(lastReply(v).text, /couldn't find/);
  assert.ok((lastReply(v).options ?? []).some((o) => o.value === 'Campus to Railway Station'));
  v = await pick(s, 'route', 'Campus to Railway Station');
  assert.strictEqual(v.activeCommand?.status, 'awaiting_confirmation');

  const same = await say(await newSession(), 'Set rickshaw fare for railway station to Rs 120');
  assert.strictEqual(same.activeCommand?.question?.field, 'price');
  assert.match(lastReply(same).text, /already ₹120/);
});

test('history: the command list includes the admin’s original words', async () => {
  const res = await call('GET', '/admin/ai/commands?campus=iitj&limit=50');
  assert.strictEqual(res.status, 200);
  assert.ok(res.json.commands.some((c: any) => c.originalPrompt === 'Change the e-rickshaw fare for Paota to ₹50'));
});
