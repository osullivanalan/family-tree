// The sides of the family (meta.sides in tree.json): for example the father's
// people and the mother's. Each side is named by one person; everyone on it is
// worked out from the tree. Pure: no DOM, so node:test can load it.
//
//   "sides": [ { "id": "osullivan", "label": "O'Sullivan", "root": "laurence-1951" },
//              { "id": "linehan",   "label": "Linehan",    "root": "mary-1949" } ]
//
// A side holds
//   - the root, their ancestors, and every descendant of those ancestors
//     (the root's blood relatives; the roots' shared children are on both sides);
//   - the people who married in, and those people's own families;
//   - the husband or wife of a blood relative even when that person belongs to
//     another side by blood (so each root still appears beside the other), but
//     not that person's family.

import { ancestorDistances, buildModel } from './model.js';

export function sidesOf(model) {
  const list = Array.isArray(model.meta?.sides) ? model.meta.sides : [];
  const ok = list.filter((s) => s && s.id && s.label && model.people.has(s.root));
  return ok.length >= 2 ? ok : [];
}

function bloodOf(model, rootId) {
  const out = new Set(ancestorDistances(model, rootId).keys());
  const stack = [...out];
  while (stack.length) {
    for (const c of model.childrenOf(stack.pop())) if (!out.has(c)) { out.add(c); stack.push(c); }
  }
  return out;
}

// Map(side id -> Set of person ids). Empty when the tree names fewer than two sides.
export function sideSets(model) {
  const sides = sidesOf(model);
  const blood = new Map(sides.map((s) => [s.id, bloodOf(model, s.root)]));
  const anyBlood = new Set();
  for (const set of blood.values()) for (const id of set) anyBlood.add(id);
  const out = new Map();
  for (const s of sides) {
    const mine = blood.get(s.id);
    const set = new Set(mine);
    // Married-in people and their families: walk outward, never into anyone's blood line.
    const queue = [...mine];
    while (queue.length) {
      const cur = queue.shift();
      const near = [...model.parentsOf(cur), ...model.childrenOf(cur), ...model.partnersOf(cur).map((x) => x.id)];
      for (const id of near) {
        if (set.has(id) || anyBlood.has(id) || !model.people.has(id)) continue;
        set.add(id);
        queue.push(id);
      }
    }
    for (const id of mine) for (const { id: partner } of model.partnersOf(id)) if (model.people.has(partner)) set.add(partner);
    out.set(s.id, set);
  }
  return out;
}

// The model with only the given people in it, for the whole-family tree and
// the outline. Unions keep the partners and children who remain; a union with
// no partner left is dropped.
export function sideModel(model, ids) {
  const tree = model.tree;
  const people = (tree.people || []).filter((p) => ids.has(p.id));
  const unions = [];
  for (const u of tree.unions || []) {
    const partners = (u.partners || []).filter((id) => ids.has(id));
    if (!partners.length) continue;
    unions.push({ ...u, partners, children: (u.children || []).filter((id) => ids.has(id)) });
  }
  return buildModel({ ...tree, people, unions });
}

// Timeline entries that name somebody on the side. An entry naming nobody
// (the town was renamed, the railway opened) stays when it has no place, or
// when the side has something else at that place.
export function sideEntries(entries, ids) {
  const named = (e) => e.people?.length > 0;
  const places = new Set();
  for (const e of entries) if (named(e) && e.place && e.people.some((id) => ids.has(id))) places.add(e.place.id);
  return entries.filter((e) => (named(e) ? e.people.some((id) => ids.has(id)) : !e.place || places.has(e.place.id)));
}
