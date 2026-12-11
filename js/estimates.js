// Estimated birth years: worked out from what is known around a person, for
// people with no birth year at all. Computed every time the site loads, never
// stored in tree.json, never rated, never a fact. Pure: no DOM.
//
// The rules, in order of preference (the first that gives a year wins):
//   1. marriage  their own marriage year, minus 25 (the earliest marriage, from a
//                union's marriage or their own marriage fact; candidates ignored)
//   2. child     the birth of their eldest child, minus 27 (the child's year as
//                recorded, or the child's own estimate, chained at most two deep)
//   3. spouse    a spouse's or partner's recorded birth year, as it is
//   4. parent    a parent's birth (recorded, or the parent's own estimate), plus 30
// The result is rounded to the nearest 5, so it cannot be mistaken for a record,
// and is shown as "~1820" (the family's own "c.1818" is data and stays as written).
//
// Never estimated:
//   - living people (model.isLiving), and anyone who may be living: no death date
//     and an estimate later than 1916, within ten years of the 1926 line in CLAUDE.md
//   - anyone with a birth year already (in `born` or a birth fact that is not a candidate)
//   - deaths: only births are estimated
// Chains are guarded against loops: a person is never estimated from themselves,
// however far round the family the chain goes.

import { isLiving, nameParts, parseDate, yearOf } from './model.js';

export const GAPS = { marriage: 25, child: 27, parent: 30 };
export const MAY_BE_LIVING_AFTER = 1916;
const MAX_CHAIN = 2;

const roundTo5 = (y) => Math.round(y / 5) * 5;

// A recorded birth year: `born`, else a birth fact that is not a candidate.
export function knownBirth(p) {
  if (!p) return null;
  const d = parseDate(p.born);
  if (d) return { year: d.year, approx: !!d.qualifier };
  const f = (Array.isArray(p.facts) ? p.facts : []).find((x) => x.type === 'birth' && x.rating !== 'uncertain' && yearOf(x.date) != null);
  if (f) { const fd = parseDate(f.date); return { year: fd.year, approx: !!fd.qualifier }; }
  return null;
}

function knownDeath(p) {
  if (!p) return null;
  const y = yearOf(p.died);
  if (y != null) return y;
  const f = (Array.isArray(p.facts) ? p.facts : []).find((x) => x.type === 'death' && x.rating !== 'uncertain' && yearOf(x.date) != null);
  return f ? yearOf(f.date) : null;
}

// Earliest marriage year: { year, unionId, partnerId }.
function firstMarriage(model, id) {
  let best = null;
  for (const u of model.unionsFor(id)) {
    if (!u.marriage || u.marriage.rating === 'uncertain') continue;
    const y = yearOf(u.marriage.date);
    if (y == null) continue;
    if (!best || y < best.year) best = { year: y, approx: !!parseDate(u.marriage.date)?.qualifier, partnerId: u.partners.find((x) => x !== id) || null };
  }
  // Marriage facts: their own, and a spouse's when that spouse married only once (so it
  // can only be this marriage). With one union, the partner is known.
  const own = model.unionsFor(id);
  const sources = [{ who: id, partnerId: own.length === 1 ? own[0].partners.find((x) => x !== id) || null : null }];
  for (const u of own) {
    for (const other of u.partners) {
      if (other !== id && model.unionsFor(other).length === 1) sources.push({ who: other, partnerId: other });
    }
  }
  for (const { who, partnerId } of sources) {
    for (const f of Array.isArray(model.get(who)?.facts) ? model.get(who).facts : []) {
      if (f.type !== 'marriage' || f.rating === 'uncertain') continue;
      const y = yearOf(f.date);
      if (y == null) continue;
      if (!best || y < best.year) best = { year: y, approx: !!parseDate(f.date)?.qualifier, partnerId };
    }
  }
  return best;
}

const cache = new WeakMap();

// Map(person id -> estimate) for everyone who gets one. Cached per model.
//   estimate: { year, raw, basis: 'marriage' | 'child' | 'spouse' | 'parent',
//               fromId, fromYear, fromApprox, fromEstimated, chain }
export function birthEstimates(model) {
  if (cache.has(model)) return cache.get(model);
  const memo = new Map(); // id -> estimate | null (final results only)

  // `stack`: people whose estimate is being worked out further up this chain.
  const work = (id, stack, depth) => {
    if (memo.has(id)) return memo.get(id);
    const p = model.get(id);
    if (!p || isLiving(p) || knownBirth(p)) return null;
    if (stack.has(id) || depth > MAX_CHAIN) return undefined; // a loop or too long a chain: no answer here
    stack.add(id);
    let est = null;
    let incomplete = false;
    // A year for someone else: recorded, or their own estimate further along the chain.
    const yearFor = (other) => {
      const k = knownBirth(model.get(other));
      if (k) return { year: k.year, approx: k.approx, estimated: false, chain: 0 };
      const e = work(other, stack, depth + 1);
      if (e === undefined) { incomplete = true; return null; }
      return e ? { year: e.raw, approx: true, estimated: true, chain: e.chain + 1, shown: e.year } : null;
    };

    const m = firstMarriage(model, id);
    if (m) est = { raw: m.year - GAPS.marriage, basis: 'marriage', fromId: m.partnerId, fromYear: m.year, fromApprox: m.approx, fromEstimated: false, chain: 0 };

    if (!est) {
      let eldest = null;
      for (const c of model.childrenOf(id)) {
        const y = yearFor(c);
        if (y && (!eldest || y.year < eldest.year || (y.year === eldest.year && !y.estimated && eldest.estimated))) eldest = { ...y, id: c };
      }
      if (eldest) est = { raw: eldest.year - GAPS.child, basis: 'child', fromId: eldest.id, fromYear: eldest.estimated ? eldest.shown : eldest.year, fromApprox: eldest.approx, fromEstimated: eldest.estimated, chain: eldest.chain };
    }

    if (!est) {
      for (const { id: sp } of model.partnersOf(id)) {
        const k = knownBirth(model.get(sp));
        if (k) { est = { raw: k.year, basis: 'spouse', fromId: sp, fromYear: k.year, fromApprox: k.approx, fromEstimated: false, chain: 0 }; break; }
      }
    }

    if (!est) {
      const parents = model.parentsOf(id);
      const known = parents.map((x) => ({ id: x, k: knownBirth(model.get(x)) })).filter((x) => x.k);
      if (known.length) {
        const pick = known.sort((a, b) => b.k.year - a.k.year)[0];
        est = { raw: pick.k.year + GAPS.parent, basis: 'parent', fromId: pick.id, fromYear: pick.k.year, fromApprox: pick.k.approx, fromEstimated: false, chain: 0 };
      } else {
        for (const x of parents) {
          const y = yearFor(x);
          if (y) { est = { raw: y.year + GAPS.parent, basis: 'parent', fromId: x, fromYear: y.shown, fromApprox: true, fromEstimated: true, chain: y.chain }; break; }
        }
      }
    }
    stack.delete(id);

    if (est) {
      est.year = roundTo5(est.raw);
      const died = knownDeath(p);
      if (died == null && est.raw > MAY_BE_LIVING_AFTER) est = null; // may be living
      else if (died != null && est.year > died) est = null;           // contradicts the death
    }
    // Only remember a final answer: one cut short by a loop may differ from the full one.
    if (!incomplete) memo.set(id, est);
    return est;
  };

  const out = new Map();
  for (const id of model.people.keys()) {
    const e = work(id, new Set(), 0);
    if (e) out.set(id, e);
  }
  cache.set(model, out);
  return out;
}

export function birthEstimate(model, id) {
  return birthEstimates(model).get(id) || null;
}

// "~1820"
export const estLabel = (est) => (est ? `~${est.year}` : '');

// "from the birth of her daughter Esther in 1845". `pron` overrides his/her/their
// (e.g. "their" when a couple share one estimate).
export function estReason(model, id, est, { pron } = {}) {
  if (!est) return '';
  const pos = pron || model.sexWord(id, 'his', 'her', 'their');
  const name = (x) => (x && model.get(x) ? nameParts(model.get(x)).given : '');
  const when = `${est.fromApprox && !est.fromEstimated ? 'about ' : ''}${est.fromYear}`;
  switch (est.basis) {
    case 'marriage': {
      const who = name(est.fromId);
      return `from ${pos} marriage${who ? ` to ${who}` : ''} in ${when}`;
    }
    case 'child': {
      const word = model.sexWord(est.fromId, 'son', 'daughter', 'child');
      return est.fromEstimated
        ? `from ${pos} ${word} ${name(est.fromId)}, who was probably born around ${est.fromYear}`
        : `from the birth of ${pos} ${word} ${name(est.fromId)} in ${when}`;
    }
    case 'spouse': {
      const u = model.unionsFor(id).find((x) => x.partners.includes(est.fromId));
      const word = u?.kind === 'partnership' ? 'partner' : model.sexWord(est.fromId, 'husband', 'wife', 'spouse');
      return `from the birth of ${pos} ${word} ${name(est.fromId)} in ${when}`;
    }
    case 'parent': {
      const word = model.sexWord(est.fromId, 'father', 'mother', 'parent');
      return est.fromEstimated
        ? `from ${pos} ${word} ${name(est.fromId)}, who was probably born around ${est.fromYear}`
        : `from the birth of ${pos} ${word} ${name(est.fromId)} in ${when}`;
    }
    default: return '';
  }
}

// "Estimated from the birth of her daughter Esther in 1845. No record gives it."
export function estSentence(model, id, est, opts) {
  const r = estReason(model, id, est, opts);
  return r ? `Estimated ${r}. No record gives it.` : '';
}

// The year to sort and place a person by: recorded, else estimated. { year, estimated }
export function birthYearOrEstimate(model, id) {
  const k = knownBirth(model.get(id));
  if (k) return { year: k.year, estimated: false };
  const e = birthEstimate(model, id);
  return e ? { year: e.year, estimated: true } : null;
}
