// Kinship: how a person is related to the viewer, in plain words.
//
// relationship(model, viewerId, targetId) returns
//   { kind, text, label, short }
//   kind:  'self' | 'blood' | 'marriage' | 'none'
//   text:  sentence for headings, e.g. "Your great-grandfather",
//          "The husband of your first cousin once removed"
//   label: the bare term, e.g. "great-grandfather", "uncle's wife"
//   short: a compact form for tree cards, e.g. "Cousin's husband"
//
// Blood relations go through the closest common ancestor. Relations by
// marriage reach one step (a relative's spouse, a spouse's relative) and,
// spelled out, one step more. Where sex is not recorded the words stay
// neutral (parent, child, sibling) and never guess.

import { ancestorDistances } from './model.js';

const ORD = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];

function ordinalNumber(n) {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

function greats(n) {
  if (n <= 0) return '';
  if (n <= 3) return 'great-'.repeat(n);
  return `${ordinalNumber(n)} great-`;
}

function removedWord(n) {
  if (n === 1) return 'once removed';
  if (n === 2) return 'twice removed';
  if (n === 3) return 'three times removed';
  return `${n} times removed`;
}

function sexOf(model, id) {
  return model.get(id)?.sex || null;
}

function pick(sex, m, f, n) {
  return sex === 'm' ? m : sex === 'f' ? f : n;
}

export function ancestorTerm(n, sex) {
  if (n === 1) return pick(sex, 'father', 'mother', 'parent');
  return greats(n - 2) + pick(sex, 'grandfather', 'grandmother', 'grandparent');
}

export function descendantTerm(n, sex) {
  if (n === 1) return pick(sex, 'son', 'daughter', 'child');
  return greats(n - 2) + pick(sex, 'grandson', 'granddaughter', 'grandchild');
}

export function cousinTerm(dA, dB) {
  const degree = Math.min(dA, dB) - 1;
  const removed = Math.abs(dA - dB);
  const deg = ORD[degree] || ordinalNumber(degree);
  return `${deg} cousin${removed ? ' ' + removedWord(removed) : ''}`;
}

// Closest common ancestor between a and b: { id, dA, dB } or null.
export function commonAncestor(model, a, b, distA, distB) {
  const da = distA || ancestorDistances(model, a);
  const db = distB || ancestorDistances(model, b);
  let best = null;
  for (const [id, x] of da) {
    if (!db.has(id)) continue;
    const y = db.get(id);
    if (!best || x + y < best.dA + best.dB || (x + y === best.dA + best.dB && Math.abs(x - y) < Math.abs(best.dA - best.dB))) {
      best = { id, dA: x, dB: y };
    }
  }
  return best;
}

// The person on `from`'s line who is a child of `ancestor`, at `dist` steps up.
function lineMember(model, distances, ancestor, dist) {
  for (const [id, d] of distances) {
    if (d === dist && model.parentsOf(id).includes(ancestor)) return id;
  }
  return null;
}

// Blood relationship of target to viewer, as a bare label (no "Your").
function bloodLabel(model, a, b, ca, distA, distB) {
  const { dA, dB, id: anc } = ca;
  const sex = sexOf(model, b);
  if (dA === 0 && dB === 0) return { label: 'you', short: 'you' };
  if (dB === 0) return simple(ancestorTerm(dA, sex));
  if (dA === 0) return simple(descendantTerm(dB, sex));
  if (dA === 1 && dB === 1) return simple(pick(sex, 'brother', 'sister', 'sibling'));
  if (dA === 1) {
    if (sex) return simple(greats(dB - 2) + pick(sex, 'nephew', 'niece'));
    // Neutral: "brother's child", "sister's grandchild".
    const sib = lineMember(model, distB, anc, dB - 1);
    const sibWord = pick(sexOf(model, sib), 'brother', 'sister', 'sibling');
    return simple(`${sibWord}'s ${descendantTerm(dB - 1, null)}`);
  }
  if (dB === 1) {
    if (sex) return simple(greats(dA - 2) + pick(sex, 'uncle', 'aunt'));
    // Neutral: "father's sibling", "grandmother's sibling".
    const up = lineMember(model, distA, anc, dA - 1);
    return simple(`${ancestorTerm(dA - 1, sexOf(model, up))}'s sibling`);
  }
  return simple(cousinTerm(dA, dB));
}

function simple(label) {
  return { label, short: label };
}

function spouseWord(model, id, union) {
  if (union && (union.kind === 'partnership' || union.kind === 'partners')) return 'partner';
  return pick(sexOf(model, id), 'husband', 'wife', 'partner');
}

function cap(s) {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

// Join a chain of terms into a phrase: ["uncle", "wife"] -> "Your uncle's wife".
// Long cousin terms read better turned round: "The husband of your first
// cousin once removed".
export function chainText(parts) {
  const head = parts.slice(0, -1);
  if (head.some((p) => p.includes('removed'))) {
    return `The ${parts[parts.length - 1]} of your ${head.join("'s ")}`;
  }
  return `Your ${parts.join("'s ")}`;
}

function shortBase(label) {
  if (label.includes('cousin')) return 'cousin';
  return label;
}

function chainResult(parts, kind = 'marriage') {
  const text = chainText(parts);
  const label = text.startsWith('Your ') ? text.slice(5) : text[0].toLowerCase() + text.slice(1);
  const shortParts = parts.map((p, i) => (i < parts.length - 1 ? shortBase(p) : p));
  return { kind, text, label, short: shortParts.join("'s ") };
}

function bloodResult(lbl) {
  return { kind: 'blood', text: `Your ${lbl.label}`, label: lbl.label, short: lbl.short };
}

// Cache ancestor maps per model; kinship is called for every card.
const cache = new WeakMap();
function distancesFor(model, id) {
  let m = cache.get(model);
  if (!m) { m = new Map(); cache.set(model, m); }
  if (!m.has(id)) m.set(id, ancestorDistances(model, id));
  return m.get(id);
}

function blood(model, a, b) {
  const distA = distancesFor(model, a);
  const distB = distancesFor(model, b);
  const ca = commonAncestor(model, a, b, distA, distB);
  if (!ca) return null;
  return { ...ca, ...bloodLabel(model, a, b, ca, distA, distB) };
}

function closest(list) {
  return list.filter(Boolean).sort((x, y) => (x.rel.dA + x.rel.dB) - (y.rel.dA + y.rel.dB))[0] || null;
}

export function relationship(model, viewerId, targetId) {
  if (!model.get(viewerId) || !model.get(targetId)) return { kind: 'none', text: '', label: '', short: '' };
  if (viewerId === targetId) return { kind: 'self', text: 'You', label: 'you', short: 'You' };

  // 1. Blood.
  const b = blood(model, viewerId, targetId);
  if (b) return bloodResult(b);

  const tSex = sexOf(model, targetId);

  // 2. Spouse or partner.
  for (const { id, union } of model.partnersOf(viewerId)) {
    if (id === targetId) {
      const w = spouseWord(model, targetId, union);
      return { kind: 'marriage', text: `Your ${w}`, label: w, short: w };
    }
  }

  // 3. Spouse of a blood relative ("your uncle's wife", "your brother-in-law").
  const viaRelative = closest(model.partnersOf(targetId).map(({ id: r, union }) => {
    if (r === viewerId) return null;
    const rel = blood(model, viewerId, r);
    return rel ? { r, union, rel } : null;
  }));
  if (viaRelative) {
    const { rel, union } = viaRelative;
    if (rel.dA === 1 && rel.dB === 1) return inLaw(pick(tSex, 'brother-in-law', 'sister-in-law', 'sibling-in-law'));
    if (rel.dA === 0 && rel.dB === 1) return inLaw(pick(tSex, 'son-in-law', 'daughter-in-law', 'child-in-law'));
    return chainResult([rel.label, spouseWord(model, targetId, union)]);
  }

  // 4. Blood relative of the viewer's spouse ("father-in-law", "wife's cousin").
  const viaSpouse = closest(model.partnersOf(viewerId).map(({ id: s, union }) => {
    const rel = blood(model, s, targetId);
    return rel ? { s, union, rel } : null;
  }));
  if (viaSpouse) {
    const { s, union, rel } = viaSpouse;
    if (rel.dA === 1 && rel.dB === 0) return inLaw(pick(tSex, 'father-in-law', 'mother-in-law', 'parent-in-law'));
    if (rel.dA === 1 && rel.dB === 1) return inLaw(pick(tSex, 'brother-in-law', 'sister-in-law', 'sibling-in-law'));
    return chainResult([spouseWord(model, s, union), rel.label]);
  }

  // 5. Two steps, spelled out.
  // 5a. Spouse of a blood relative of the viewer's spouse: "your wife's brother's wife".
  for (const { id: s, union: su } of model.partnersOf(viewerId)) {
    const hit = closest(model.partnersOf(targetId).map(({ id: r, union }) => {
      if (r === s) return null;
      const rel = blood(model, s, r);
      return rel ? { r, union, rel } : null;
    }));
    if (hit) return chainResult([spouseWord(model, s, su), hit.rel.label, spouseWord(model, targetId, hit.union)]);
  }
  // 5b. Blood relative of a blood relative's spouse: "your son's mother-in-law".
  const candidates = [];
  for (const pid of model.people.keys()) {
    if (pid === viewerId) continue;
    for (const { id: s2, union } of model.partnersOf(pid)) {
      if (s2 === viewerId) continue;
      const relT = blood(model, s2, targetId);
      if (!relT) continue;
      const relR = blood(model, viewerId, pid);
      if (!relR) continue;
      candidates.push({ pid, s2, union, relT, relR, rel: { dA: relR.dA + relT.dA, dB: relR.dB + relT.dB } });
    }
  }
  const c = closest(candidates);
  if (c) {
    if (c.relT.dA === 1 && c.relT.dB === 0) return chainResult([c.relR.label, pick(tSex, 'father-in-law', 'mother-in-law', 'parent-in-law')]);
    if (c.relT.dA === 1 && c.relT.dB === 1) return chainResult([c.relR.label, pick(tSex, 'brother-in-law', 'sister-in-law', 'sibling-in-law')]);
    return chainResult([c.relR.label, spouseWord(model, c.s2, c.union), c.relT.label]);
  }

  // 6. Anything further: connected, but too far to name simply.
  if (connected(model, viewerId, targetId)) {
    return { kind: 'marriage', text: 'Related through marriage', label: 'related through marriage', short: 'by marriage' };
  }
  return { kind: 'none', text: 'Not yet linked to you in the tree', label: 'not yet linked', short: '' };
}

function inLaw(word) {
  return { kind: 'marriage', text: `Your ${word}`, label: word, short: word };
}

function connected(model, a, b) {
  const seen = new Set([a]);
  const queue = [a];
  while (queue.length) {
    const cur = queue.shift();
    if (cur === b) return true;
    const next = [...model.parentsOf(cur), ...model.childrenOf(cur), ...model.partnersOf(cur).map((x) => x.id)];
    for (const n of next) if (!seen.has(n)) { seen.add(n); queue.push(n); }
  }
  return false;
}

// Card label: capitalised, falling back to the short form when long.
export function cardLabel(rel, max = 26) {
  if (!rel || !rel.text) return '';
  if (rel.kind === 'self') return 'You';
  const full = cap(rel.label);
  if (full.length <= max) return full;
  return cap(rel.short);
}

export { cap };
