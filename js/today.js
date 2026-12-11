// "The family today": the households of the living family, worked out from
// tree.json (today, pets, unions, the "now-…" home events). Pure: no DOM, so
// node:test can check it.
//
// tree.today = { title, kicker, year, root, wider, listed, intro, closing,
//                sections: { <union or person id>: { text, photos } }, gallery, captions }
// tree.pets  = [{ id, name, kind, age, asOf, with: [person ids], photo, note }]

import { yearOf } from './model.js';

const MILESTONES = { 1: 'Paper', 5: 'Wooden', 10: 'Tin', 15: 'Crystal', 20: 'China', 25: 'Silver', 30: 'Pearl', 35: 'Coral', 40: 'Ruby', 45: 'Sapphire', 50: 'Golden', 55: 'Emerald', 60: 'Diamond', 65: 'Blue sapphire', 70: 'Platinum' };

export const milestoneName = (years) => MILESTONES[years] || null;

// A pet's age in the page's year, from the age the family gave and when they gave it.
export function petAge(pet, year) {
  if (pet.age == null) return null;
  const told = yearOf(pet.asOf);
  return pet.age + (told && year ? Math.max(0, year - told) : 0);
}

const photosOf = (list) => (list || []).map((x) => (typeof x === 'string' ? { file: x } : x)).filter((x) => x?.file);

export function deriveToday(model) {
  const cfg = model.tree.today;
  if (!cfg || !model.unions.get(cfg.root)) return null;
  const year = cfg.year;
  const pets = model.tree.pets || [];
  const homes = (model.tree.events || []).filter((e) => e.id?.startsWith('now-') && e.place);
  const places = new Map((model.tree.places || []).map((p) => [p.id, p]));

  const household = (headId, union, { isRoot = false } = {}) => {
    const adults = union ? [headId, ...union.partners.filter((x) => x !== headId)].filter((x) => model.get(x)) : [headId];
    const children = isRoot ? [] : (union?.children || []).filter((c) => model.get(c));
    const id = union?.id || headId;
    const sec = cfg.sections?.[id] || {};
    const m = union?.marriage?.date || null;
    const years = m && year ? year - yearOf(m) : null;
    const home = homes.find((e) => (e.people || []).some((x) => adults.includes(x)));
    const mine = pets.filter((x) => (x.with || []).some((w) => adults.includes(w) || children.includes(w)));
    return {
      id, head: headId, isRoot, adults, children,
      pets: mine,
      marriage: m, yearsMarried: years != null && years >= 0 ? years : null, milestone: years != null ? milestoneName(years) : null,
      home: home ? places.get(home.place) || null : null,
      text: sec.text || '',
      // The household's own photos, then any filed under one of its people or pets.
      photos: photosOf([...(sec.photos || []), ...[...adults, ...children, ...mine.map((x) => x.id)].filter((x) => x !== id).flatMap((x) => cfg.sections?.[x]?.photos || [])]),
    };
  };

  const root = model.unions.get(cfg.root);
  const households = [household(root.partners[0], root, { isRoot: true })];
  for (const c of root.children || []) {
    if (!model.get(c)) continue;
    const unions = model.unionsFor(c);
    if (unions.length) for (const u of unions) households.push(household(c, u));
    else households.push(household(c, null));
  }

  // The rest of the root couple's own generation: brothers and sisters and their families.
  const wider = [];
  const w = cfg.wider && model.unions.get(cfg.wider);
  if (w) for (const c of w.children || []) if (model.get(c) && !root.partners.includes(c)) wider.push(c);

  const grandchildren = households.slice(1).reduce((n, h) => n + h.children.length, 0);
  const petKinds = new Map();
  for (const x of pets) petKinds.set(x.kind || 'pet', (petKinds.get(x.kind || 'pet') || 0) + 1);
  return {
    cfg, year, households, wider, pets,
    gallery: photosOf(cfg.gallery),
    stats: {
      children: households.length - 1 > 0 ? (root.children || []).filter((c) => model.get(c)).length : 0,
      grandchildren, pets: pets.length, petKinds,
      generations: 1 + (households.length > 1 ? 1 : 0) + (grandchildren ? 1 : 0),
      yearsMarried: households[0].yearsMarried, milestone: households[0].milestone,
    },
  };
}

// The private notes for a view: "christmas", "christmas/u-claire-oliver", "timeline", "person/gerard-1956".
export function notesFor(tree, view) {
  return (tree.privateNotes || []).filter((n) => n.view === view && n.text).map((n) => n.text);
}
