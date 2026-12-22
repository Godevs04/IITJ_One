/** E-rickshaw fares (the Cab & Auto screen). Drivers and service details stay on the E-rickshaw page. */
import type { ErickshawFare } from '@iitj1/types';
import { getErickshaw, getMeta, putErickshaw } from '../../../store';
import { keywords, rupees } from '../normalize';
import { ActionError, emptyResolution, str, type ActionContext, type ActionDefinition, type Params, type Resolution } from './types';

function resolveFare(p: Params, fares: ErickshawFare[], r: Resolution): ErickshawFare | null {
  const ref = str(p.route);
  const opts = (list: ErickshawFare[]) => list.slice(0, 8).map((f) => ({ label: `${f.route} · ${rupees(f.price)}`, value: f.route }));
  if (!ref) {
    r.options.route = opts(fares);
    return null;
  }
  const exact = fares.find((f) => f.route.toLowerCase() === ref.toLowerCase());
  const words = keywords(ref);
  const list = exact ? [exact] : fares.filter((f) => words.length > 0 && words.every((w) => `${f.route} ${f.description ?? ''}`.toLowerCase().includes(w)));
  if (list.length === 1) {
    r.params.route = list[0].route;
    r.entities.push({ field: 'route', kind: 'erickshaw_fare', id: list[0].route, label: `${list[0].route} (${rupees(list[0].price)})` });
    return list[0];
  }
  if (list.length > 1) {
    delete r.params.route;
    r.questions.route = 'More than one fare matches. Which route?';
    r.options.route = opts(list);
  } else {
    r.fieldErrors.route = `I couldn't find an e-rickshaw fare for “${ref.slice(0, 60)}”.`;
    r.options.route = opts(fares);
  }
  return null;
}

export const updateErickshawFareAction: ActionDefinition = {
  name: 'update_erickshaw_fare',
  fields: [
    { name: 'route', label: 'Route', describe: 'Which fare route (e.g. "Campus to Paota")', kind: 'ref', max: 200, required: true, question: 'Which route’s fare should change?' },
    { name: 'price', label: 'New fare', describe: 'New fare in rupees', kind: 'money', required: true, question: 'What should the new fare be?' },
  ],
  resolve: async (p, ctx: ActionContext) => {
    const r = emptyResolution(p);
    const doc = await getErickshaw(ctx.campusId);
    if (!doc?.fares.length) {
      // Not an exception: resolve runs on every message and must not fail the whole request.
      r.fieldErrors.route = 'No e-rickshaw fares are set up yet — add them on the E-rickshaw page first.';
      return r;
    }
    const fare = resolveFare(p, doc.fares, r);
    if (fare) r.data.fare = fare;
    return r;
  },
  validate: async (p, r) => {
    const fare = r.data.fare as ErickshawFare;
    if (Number(p.price) === fare.price) return [{ field: 'price', message: `The fare is already ${rupees(fare.price)}.` }];
    if (Number(p.price) > 2000) return [{ field: 'price', message: 'That fare looks too high — please check it.' }];
    return [];
  },
  preview: async (p, r) => {
    const fare = r.data.fare as ErickshawFare;
    const change = Number(p.price) - fare.price;
    return {
      title: 'Change e-rickshaw fare',
      subtitle: fare.route,
      rows: [
        { label: 'Route', value: fare.route },
        { label: 'Fare', before: rupees(fare.price), value: rupees(Number(p.price)) },
        { label: 'Shown in', value: 'Cab & Auto screen in the app' },
      ],
      warnings: Math.abs(change) >= fare.price ? [`That is a ${change > 0 ? 'rise' : 'cut'} of ${rupees(Math.abs(change))} — more than the current fare.`] : [],
      notification: 'No',
    };
  },
  execute: async (p, r, ctx) => {
    const fare = r.data.fare as ErickshawFare;
    const doc = await getErickshaw(ctx.campusId);
    if (!doc) throw new ActionError('E-rickshaw details are no longer available.');
    const idx = doc.fares.findIndex((f) => f.route === fare.route);
    if (idx < 0) throw new ActionError('That fare no longer exists.');
    const fares = doc.fares.map((f, i) => (i === idx ? { ...f, price: Number(p.price) } : f));
    const expected = (await getMeta(ctx.campusId)).versions.erickshaw;
    await putErickshaw({ ...doc, fares }, ctx.admin.email, expected);
    const summary = `Changed e-rickshaw fare ${fare.route}: ${rupees(fare.price)} → ${rupees(Number(p.price))}`;
    return { summary, message: `Done — the ${fare.route} fare is now ${rupees(Number(p.price))}.` };
  },
};
