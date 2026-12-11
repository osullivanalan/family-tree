// Places: turns the place text written on facts ("20 Albert Road, Glasthule")
// into an entry in tree.json's places[] (with coordinates for the map).
// Pure: no DOM, so node:test can load it.
//
// A fact, a union's marriage or an event names its place in one of two ways:
//   placeId: "albert-road"            explicit, always wins
//   place:   "20 Albert Road, Glasthule"   resolved through each place's `match` list
//
// Matching is forgiving. Both the text and every alias are reduced to a key:
// lower case, accents and curly quotes plain, anything in brackets dropped, a
// trailing ", Co. Dublin" (any county), ", Dublin" or ", Ireland" dropped, and a
// leading house number dropped. Then, most specific first:
//   1. the whole key                       "violet cottage, albert road, glasthule"
//   2. shorter runs of its comma parts, longest first; at equal length the run
//      that keeps the first part wins ("sandycove" before "kingstown" for
//      "Sandycove, Kingstown"), then the one that drops it
//      ("albert road, glasthule", then "glasthule")
// The first alias that equals one of these is the place.

export const PRECISIONS = ['exact', 'street', 'area'];

export const PRECISION_WORDS = {
  exact: 'Exact spot',
  street: 'On the street, not the house',
  area: 'The area, not an exact spot',
};

export function placeKey(text) {
  let t = String(text ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  t = t.replace(/[‘’ʼ`]/g, "'").replace(/[“”]/g, '"');
  t = t.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  for (;;) {
    const before = t;
    t = t.replace(/,\s*(co\.?|county)\s+[a-z]+\s*$/, '').replace(/,\s*(dublin|ireland)\s*$/, '').replace(/[\s,.]+$/, '').trim();
    if (t === before) break;
  }
  t = t.replace(/^(no\.?\s*)?\d+[a-z]?\s+/, '');
  return t.split(',').map((s) => s.trim()).filter(Boolean).join(', ');
}

// Candidate keys for a place text, most specific first.
export function candidateKeys(text) {
  const key = placeKey(text);
  if (!key) return [];
  const parts = key.split(', ');
  const out = [key];
  for (let len = parts.length - 1; len >= 1; len--) {
    for (let start = 0; start + len <= parts.length; start++) {
      const k = parts.slice(start, start + len).join(', ');
      if (!out.includes(k)) out.push(k);
    }
  }
  return out;
}

export function buildPlaceIndex(places) {
  const list = Array.isArray(places) ? places.filter((p) => p && p.id) : [];
  const byId = new Map(list.map((p) => [p.id, p]));
  const byKey = new Map();
  const clashes = [];
  for (const p of list) {
    for (const alias of [p.name, ...(Array.isArray(p.match) ? p.match : [])]) {
      const k = placeKey(alias);
      if (!k) continue;
      const had = byKey.get(k);
      if (had && had !== p) { clashes.push({ key: k, a: had.id, b: p.id }); continue; }
      byKey.set(k, p);
    }
  }
  return { list, byId, byKey, clashes };
}

// The place for a piece of text (and/or an explicit id): the place object or null.
export function resolvePlace(index, text, placeId = null) {
  if (!index) return null;
  if (placeId) return index.byId.get(placeId) || null;
  if (!text) return null;
  for (const k of candidateKeys(text)) {
    const hit = index.byKey.get(k);
    if (hit) return hit;
  }
  return null;
}

// Every place text in the tree that a dated item uses, with where it is used:
// [{ where, text, placeId, dated }]. The validator warns about the ones that resolve to nothing.
export function placeUses(tree) {
  const out = [];
  for (const p of tree.people || []) {
    if (p.birthPlace) out.push({ where: `${p.id} birthPlace`, text: p.birthPlace, dated: !!p.born });
    if (p.deathPlace) out.push({ where: `${p.id} deathPlace`, text: p.deathPlace, dated: !!p.died });
    for (const [i, f] of (p.facts || []).entries()) {
      if (f.place || f.placeId) out.push({ where: `${p.id} facts[${i}] (${f.type})`, text: f.place, placeId: f.placeId, dated: !!f.date });
    }
  }
  for (const u of tree.unions || []) {
    const m = u.marriage;
    if (m && (m.place || m.placeId)) out.push({ where: `${u.id} marriage`, text: m.place, placeId: m.placeId, dated: !!m.date });
  }
  for (const e of tree.events || []) {
    if (e.place) out.push({ where: `events ${e.id}`, placeId: e.place, dated: !!e.date, isEvent: true });
  }
  return out;
}

// Distance in kilometres between two points (for sanity checks and presets).
export function distanceKm(a, b) {
  const R = 6371;
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
