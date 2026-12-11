// The family's story in date order, and where it happened. Derived from data
// that already exists (people's facts, born/died, unions' marriages) plus the
// top-level events[]; nothing is copied into a second list.
// Pure: no DOM, so node:test can load it. timeline-view.js draws it and
// map-view.js groups the same entries by place.
//
// One entry per thing that happened:
//   - each person's birth and death, once: the best-rated record that is not a
//     candidate, else the family's born/died. When a record and the 2023 document
//     disagree, the entry carries a note giving the document's version.
//   - each union's marriage (a partner's own marriage fact for the same year is
//     folded into it)
//   - every other dated fact. Identical facts on several people (same type, date,
//     place and value) become one entry naming them all.
//   - candidate records (rated uncertain) are entries of their own, worded
//     "may have", never as fact
//   - events[]: family events and a few historical ("context") ones
//   - living people: a birth year and a first name, nothing else
//
// Which entries each view shows (documented in data/SCHEMA.md):
//   "Your story"   the couples in the viewer's line, oldest first, each as a
//                  chapter: their births, marriages and deaths always, plus their
//                  facts marked `key: true`, plus historical events in that
//                  couple's years. Ends with the viewer, their partner and children.
//   "Whole family" every entry marked `key: true`, every event, plus births,
//                  marriages and deaths of the viewer's line.
//   "Everything"   every dated entry.
//   Living people's births outside the viewer's line go in a compact final list.

import { RATINGS, ancestorDistances, formatDate, isLiving, parseDate, yearOf } from './model.js';
import { datesDisagree } from './questions.js';
import { resolvePlace } from './places.js';
import { birthYearOrEstimate } from './estimates.js';

export const TIMELINE_MODES = ['story', 'family', 'all'];

// Sortable number for a date string; null when there is none.
export function dateSortKey(s) {
  const d = parseDate(s);
  if (!d) return null;
  if (d.qualifier === 'after') return d.year * 10000 + 1300;
  let k = d.year * 10000 + (d.month || 0) * 100 + (d.day || 0);
  if (d.qualifier === 'before') k -= 1;
  return k;
}

// "16 May 1876", "May 1876", "1876", "about 1879": the date as shown on an entry.
export function entryDate(s) {
  return formatDate(s);
}

const precisionOf = (s) => { const d = parseDate(s); return d ? (d.day ? 3 : d.month ? 2 : 1) - (d.qualifier ? 1 : 0) : 0; };
const ratingIndex = (r) => { const i = RATINGS.indexOf(r); return i < 0 ? RATINGS.length : i; };

// " at ", " in ", " in the ": the preposition before a place as written.
export function placePrep(text) {
  const t = String(text || '').trim();
  if (/^(catholic|roman catholic|church|parish)\b/i.test(t)) return ' in the ';
  if (/^\d|^(st|ss|the)\s|\b(road|street|house|cottage|cottages|place|gardens|view|terrace|hospital|hospice|avenue|lane|square|chapel|church)\b/i.test(t)) return ' at ';
  return ' in ';
}

const KIND_ORDER = { birth: 0, baptism: 1, marriage: 2, residence: 3, census: 3, occupation: 3, emigration: 3, other: 4, event: 4, death: 5, burial: 6 };

export function compareEntries(a, b) {
  return (a.sort ?? Infinity) - (b.sort ?? Infinity)
    || (a.context ? 1 : 0) - (b.context ? 1 : 0)
    || (KIND_ORDER[a.kind] ?? 4) - (KIND_ORDER[b.kind] ?? 4)
    || a.order - b.order;
}

// Every entry, in date order (undated family events last: they show on the map only).
export function collectEntries(model, { placeIndex = null } = {}) {
  const meta = model.meta || {};
  const defRating = meta.defaultRating || 'family';
  const doc = model.sources.get(meta.defaultSource);
  const docName = doc?.date ? `The ${doc.date} document` : 'The family document';
  const out = [];
  let order = 0;

  const add = (e) => {
    const placeText = e.placeText || null;
    const place = resolvePlace(placeIndex, placeText, e.placeId || null);
    const entry = {
      id: e.id,
      date: e.date || null,
      sort: dateSortKey(e.date),
      year: yearOf(e.date),
      kind: e.kind,
      people: e.people || [],
      parts: e.parts,
      detail: e.detail || null,
      note: e.note || null,
      placeText: placeText || (place ? place.name : null),
      place,
      rating: e.rating === null ? null : (RATINGS.includes(e.rating) ? e.rating : defRating),
      sources: e.sources || [],
      isKey: !!e.isKey,
      vital: !!e.vital,
      candidate: e.rating === 'uncertain',
      living: !!e.living,
      context: !!e.context,
      origin: e.origin,
      order: order++,
    };
    out.push(entry);
    return entry;
  };

  // Parts of a sentence: strings, { person: id }, { place: true } (the place as written, linked to the map).
  const withPlace = (parts, text, placeId) => (text || placeId ? [...parts, placePrep(text), { place: true }] : parts);

  // Union marriages, by person and year, so a partner's marriage fact folds into its union.
  const unionMarriage = new Map(); // `${personId}|${year}` -> union
  for (const u of model.unions.values()) {
    const y = yearOf(u.marriage?.date);
    if (y == null) continue;
    for (const pid of u.partners || []) unionMarriage.set(`${pid}|${y}`, u);
  }
  const foldedKey = new Set(); // union ids whose marriage is key through a folded fact

  const generic = [];
  for (const p of model.people.values()) {
    if (isLiving(p)) {
      if (p.born) add({ id: `${p.id}-birth`, date: String(yearOf(p.born)), kind: 'birth', people: [p.id], parts: [{ person: p.id }, ' was born'], rating: p.bornRating || defRating, vital: true, living: true, origin: 'person' });
      continue;
    }
    const facts = Array.isArray(p.facts) ? p.facts : [];
    const used = new Set();
    for (const type of ['birth', 'death']) {
      const fam = type === 'birth' ? p.born : p.died;
      const famPlace = type === 'birth' ? p.birthPlace : p.deathPlace;
      const verb = type === 'birth' ? ' was born' : ' died';
      const recs = facts.filter((f) => f.type === type && f.date && f.rating !== 'uncertain')
        .sort((a, b) => ratingIndex(a.rating) - ratingIndex(b.rating) || precisionOf(b.date) - precisionOf(a.date));
      for (const f of recs) used.add(f);
      if (recs.length) {
        const main = recs[0];
        const disagree = fam && recs.every((f) => datesDisagree(fam, f.date));
        const place = main.place || (disagree ? null : famPlace) || null;
        add({
          id: `${p.id}-${type}`, date: main.date, kind: type, people: [p.id],
          parts: withPlace([{ person: p.id }, verb], place, main.placeId),
          placeText: place, placeId: main.placeId,
          note: disagree ? `${docName} says ${formatDate(fam)}.` : null,
          rating: main.rating, sources: main.sources, isKey: recs.some((f) => f.key), vital: true, origin: 'fact',
        });
      } else if (fam) {
        add({
          id: `${p.id}-${type}`, date: fam, kind: type, people: [p.id],
          parts: withPlace([{ person: p.id }, verb], famPlace), placeText: famPlace,
          rating: (type === 'birth' ? p.bornRating : p.diedRating) || defRating,
          sources: [p.source || meta.defaultSource].filter(Boolean), vital: true, origin: 'person',
        });
      }
    }
    for (const [i, f] of facts.entries()) {
      if (used.has(f) || !f.date) continue;
      if (f.type === 'marriage' && f.rating !== 'uncertain') {
        const u = unionMarriage.get(`${p.id}|${yearOf(f.date)}`);
        if (u) { if (f.key) foldedKey.add(u.id); continue; }
      }
      generic.push({ p, f, i });
    }
  }

  // Other facts; identical ones on several people become one entry.
  const merged = new Map();
  for (const { p, f, i } of generic) {
    const k = [f.type, f.date, f.place || '', f.placeId || '', f.value || '', f.label || '', f.rating].join('|');
    if (merged.has(k)) { const m = merged.get(k); m.people.push(p.id); m.isKey ||= !!f.key; continue; }
    merged.set(k, { p, f, i, people: [p.id], isKey: !!f.key });
  }
  for (const { p, f, i, people, isKey } of merged.values()) {
    const maybe = f.rating === 'uncertain';
    const who = [];
    people.forEach((id, n) => { if (n) who.push(n === people.length - 1 ? ' and ' : ', '); who.push({ person: id }); });
    const plural = people.length > 1;
    const year = yearOf(f.date);
    let parts;
    let detail = f.value || null;
    switch (f.type) {
      case 'birth': parts = withPlace([...who, maybe ? ' may have been born' : ' was born'], f.place, f.placeId); break;
      case 'death': parts = withPlace([...who, maybe ? ' may have died' : ' died'], f.place, f.placeId); break;
      case 'baptism': parts = withPlace([...who, maybe ? ' may have been baptised' : (plural ? ' were baptised' : ' was baptised')], f.place, f.placeId); break;
      case 'burial': parts = withPlace([...who, maybe ? ' may have been buried' : (plural ? ' were buried' : ' was buried')], f.place, f.placeId); break;
      case 'emigration': parts = withPlace([...who, maybe ? ' may have emigrated' : ' emigrated'], f.place, f.placeId); break;
      case 'marriage': {
        const partners = model.partnersOf(p.id);
        const other = !plural && partners.length === 1 ? partners[0].id : null;
        parts = withPlace([...who, ...(other ? [' and ', { person: other }] : []), maybe ? ' may have married' : ' married'], f.place, f.placeId);
        if (other) people.push(other);
        break;
      }
      case 'residence': parts = withPlace([...who, maybe ? ' may have been living' : (plural ? ' were living' : ' was living')], f.place, f.placeId); break;
      case 'census': {
        const lead = `The ${year} census lists `;
        parts = [maybe ? `${lead}someone who may be ` : lead, ...who];
        if (f.place || f.placeId) parts.push(' at ', { place: true });
        break;
      }
      case 'occupation':
        if (f.value) {
          parts = withPlace([...who, maybe ? ' may be the one recorded as “' : (plural ? ' were recorded as “' : ' was recorded as “'), f.value, '”'], f.place, f.placeId);
          detail = null;
        } else {
          parts = withPlace([...who, ' was working'], f.place, f.placeId);
        }
        break;
      default: {
        const text = f.value || f.label || 'A fact';
        parts = [...who, ': ', text];
        if ((f.place || f.placeId) && !f.value) parts = withPlace(parts, f.place, f.placeId);
        detail = null;
      }
    }
    add({
      id: `${p.id}-${f.type}-${f.date}-${i}`, date: f.date, kind: f.type, people, parts, detail,
      placeText: f.place || null, placeId: f.placeId || null,
      rating: f.rating, sources: f.sources, isKey, origin: 'fact',
      vital: !maybe && ['birth', 'death', 'marriage'].includes(f.type),
    });
  }

  // Marriages.
  for (const u of model.unions.values()) {
    const m = u.marriage;
    if (!m?.date) continue;
    const partners = (u.partners || []).filter((x) => model.get(x));
    if (!partners.length) continue;
    // A living couple's wedding is shown by date only, never with a place.
    const priv = partners.some((x) => isLiving(model.get(x)));
    const who = partners.length === 2 ? [{ person: partners[0] }, ' and ', { person: partners[1] }] : [{ person: partners[0] }];
    add({
      id: `${u.id}-marriage`, date: m.date, kind: 'marriage', people: partners,
      parts: withPlace([...who, m.rating === 'uncertain' ? ' may have married' : ' married'], priv ? null : m.place, priv ? null : m.placeId),
      placeText: priv ? null : m.place || null, placeId: priv ? null : m.placeId || null,
      rating: m.rating, sources: m.sources, isKey: !!m.key || foldedKey.has(u.id), vital: true, origin: 'union',
    });
  }

  // Family and historical events.
  for (const e of model.tree.events || []) {
    if (!e || !e.id || !e.title) continue;
    if (e.kind === 'world') continue; // the wider world is shown beside the timeline (world.js), not in it
    const context = e.kind === 'context';
    add({
      id: `event-${e.id}`, date: e.date || null, kind: 'event', people: (e.people || []).filter((x) => model.get(x)),
      parts: [e.title], detail: e.text || null, placeId: e.place || null,
      rating: context && !e.rating ? null : e.rating, sources: e.sources, isKey: context || e.key !== false,
      context, origin: 'event',
    });
  }

  return out.sort(compareEntries);
}

// ---------- whose line ----------

// The line the personal views follow: the viewer's own ancestors; for someone who
// married in with no parents recorded, their partner's; otherwise none.
//   { via: 'own' | 'spouse' | 'none', from, spouseId, dist: Map(id -> generations up from `from`) }
export function viewerLine(model, viewerId) {
  const own = ancestorDistances(model, viewerId);
  if (own.size > 1) return { via: 'own', from: viewerId, spouseId: null, dist: own };
  for (const { id } of model.partnersOf(viewerId)) {
    const d = ancestorDistances(model, id);
    if (d.size > 1) return { via: 'spouse', from: id, spouseId: id, dist: d };
  }
  return { via: 'none', from: viewerId, spouseId: null, dist: own };
}

// The people whose births, marriages and deaths the "Whole family" view always shows.
export function lineIds(model, viewerId) {
  let line = viewerLine(model, viewerId);
  if (line.via === 'none' && model.meta.defaultViewer && model.meta.defaultViewer !== viewerId) line = viewerLine(model, model.meta.defaultViewer);
  const ids = new Set(line.dist.keys());
  ids.add(viewerId);
  return ids;
}

const dated = (e) => e.sort != null;

// "Whole family": { main, living } where `living` is the compact list of living people's births.
export function selectFamily(entries, model, viewerId) {
  const ids = lineIds(model, viewerId);
  const inLine = (e) => e.people.some((id) => ids.has(id));
  const main = entries.filter((e) => dated(e) && (
    e.origin === 'event' ? e.isKey
      : e.living ? inLine(e)
        : e.isKey || (e.vital && !e.candidate && inLine(e))));
  const shown = new Set(main);
  return { main, living: entries.filter((e) => dated(e) && e.living && !shown.has(e)) };
}

// "Everything": every dated entry; living people's births still in the compact list.
export function selectAll(entries) {
  return { main: entries.filter((e) => dated(e) && !e.living), living: entries.filter((e) => dated(e) && e.living) };
}

export function groupByDecade(list) {
  const groups = [];
  for (const e of list) {
    const decade = Math.floor(e.year / 10) * 10;
    let g = groups[groups.length - 1];
    if (!g || g.decade !== decade) { g = { decade, label: `${decade}s`, entries: [] }; groups.push(g); }
    g.entries.push(e);
  }
  return groups;
}

// ---------- "Your story": the viewer's line as chapters ----------
//
// { via, from, spouseId, chapters: [{ id, partners, gen, start, entries, child, childCount, isViewer }] }
// Chapters: every couple (union) with a child in the line, oldest generation first
// (then by when the chapter starts), then the viewer's own chapter: the viewer,
// their partners and their children's births.
export function storyChapters(model, entries, viewerId) {
  const line = viewerLine(model, viewerId);
  if (line.via === 'none') return { via: 'none', from: viewerId, spouseId: null, chapters: [] };
  const inLine = new Set(line.dist.keys());
  const chapters = [];
  const seen = new Set();
  for (const [id, d] of line.dist) {
    if (d === 0) continue;
    for (const u of model.unionsFor(id)) {
      if (seen.has(u.id)) continue;
      const child = (u.children || []).find((c) => inLine.has(c));
      if (!child) continue;
      seen.add(u.id);
      const partners = (u.partners || []).filter((x) => model.get(x));
      chapters.push({
        id: u.id, union: u, partners, child, childCount: (u.children || []).filter((c) => model.get(c)).length,
        gen: Math.max(...partners.map((x) => line.dist.get(x) ?? 0)), isViewer: false,
      });
    }
  }
  // The viewer's own chapter: partners (the one they share the line with first) and children.
  const vUnions = [...model.unionsFor(viewerId)].sort((a, b) => (b.partners.includes(line.spouseId) ? 1 : 0) - (a.partners.includes(line.spouseId) ? 1 : 0));
  const vPartners = [viewerId];
  const vChildren = [];
  for (const u of vUnions) {
    for (const x of u.partners) if (x !== viewerId && model.get(x) && !vPartners.includes(x)) vPartners.push(x);
    for (const c of u.children || []) if (model.get(c) && !vChildren.includes(c)) vChildren.push(c);
  }
  chapters.push({ id: 'you', union: vUnions[0] || null, partners: vPartners, children: vChildren, gen: -1, isViewer: true, child: null, childCount: 0 });

  const story = entries.filter((e) => dated(e) && !e.context);
  for (const ch of chapters) {
    const members = new Set(ch.partners);
    const kids = new Set(ch.children || []);
    ch.entries = story.filter((e) => {
      if (e.people.some((id) => members.has(id))) return (e.vital && !e.candidate) || (e.isKey && !e.living);
      return ch.isViewer && e.kind === 'birth' && e.vital && e.people.some((id) => kids.has(id));
    });
    const marriage = ch.union ? ch.entries.find((e) => e.id === `${ch.union.id}-marriage`) : null;
    ch.start = marriage ? marriage.year : (ch.entries.length ? Math.min(...ch.entries.map((e) => e.year)) : null);
    // When the couple's own years began, for placing historical events: their marriage, else the first birth.
    const births = ch.entries.filter((e) => e.kind === 'birth' && e.people.some((id) => members.has(id))).map((e) => e.year);
    ch.period = marriage ? marriage.year : (births.length ? Math.min(...births) : null);
    // Birth years, recorded or estimated (estimates.js): the order within a generation, and,
    // for a couple with no dated entries at all, where the chapter sits in time.
    const born = ch.partners.map((id) => birthYearOrEstimate(model, id)).filter(Boolean);
    ch.bornFrom = born.length ? Math.min(...born.map((b) => b.year)) : null;
    ch.estimated = !ch.entries.length && born.length > 0 && born.every((b) => b.estimated);
    if (ch.start == null && born.length) ch.start = ch.bornFrom;
    // The wider world (world.js) also places its years by this, falling back to the estimate.
    ch.worldPeriod = ch.period ?? ch.bornFrom;
  }
  chapters.sort((a, b) => (b.gen - a.gen)
    || ((a.bornFrom ?? a.start ?? Infinity) - (b.bornFrom ?? b.start ?? Infinity))
    || ((a.start ?? Infinity) - (b.start ?? Infinity))
    || ((model.order.get(a.partners[0]) ?? 0) - (model.order.get(b.partners[0]) ?? 0)));

  // Historical events go to the chapter of the couple whose years had most recently begun
  // (married, or else born) when it happened; before every chapter, to the first one.
  const timed = chapters.filter((c) => c.period != null).sort((a, b) => a.period - b.period);
  if (timed.length) {
    for (const e of entries.filter((x) => dated(x) && x.context)) {
      let target = timed[0];
      for (const c of timed) if (c.period <= e.year) target = c;
      target.entries.push(e);
    }
  }
  for (const c of chapters) c.entries.sort(compareEntries);
  return { via: line.via, from: line.from, spouseId: line.spouseId, chapters };
}

// ---------- places ----------

// Places with what happened there: [{ place, entries, first, last }], ordered by
// first appearance (places with only undated events last). Living people's
// births carry no place, so no living person's address can appear.
export function placesWithEntries(entries) {
  const byPlace = new Map();
  for (const e of entries) {
    if (!e.place || e.place.lat == null || (e.place.lng ?? e.place.lon) == null) continue;
    if (e.living && e.origin !== 'event') continue;
    if (!byPlace.has(e.place.id)) byPlace.set(e.place.id, { place: e.place, entries: [] });
    byPlace.get(e.place.id).entries.push(e);
  }
  const out = [...byPlace.values()].map((x) => {
    x.entries.sort(compareEntries);
    // The family's own entries set the order and the years; history only when there is nothing else.
    const own = x.entries.filter((e) => !e.context);
    const basis = own.length ? own : x.entries;
    const years = basis.map((e) => e.year).filter((y) => y != null);
    return { ...x, first: years.length ? Math.min(...years) : null, last: years.length ? Math.max(...years) : null, firstSort: basis.find(dated)?.sort ?? null };
  });
  out.sort((a, b) => (a.firstSort ?? Infinity) - (b.firstSort ?? Infinity) || a.place.name.localeCompare(b.place.name));
  out.forEach((x, i) => { x.n = i + 1; });
  return out;
}
