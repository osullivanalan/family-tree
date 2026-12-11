// The Sources page's logic: which website or archive each source came from,
// who each source is cited for, and the key records. Pure: no DOM, so node:test
// can load it.
//
// tree.json's archives[] holds one entry per website or repository. A source
// belongs to the archive whose `match` list (or name) agrees with the source's
// free-text `collection`, compared forgivingly (see collectionKey).

import { isLiving, parseDate } from './model.js';

// Case, accents, curly quotes, brackets' punctuation, "the" and extra spaces ignored:
// "Civil registration, General Register Office (irishgenealogy.ie)" ->
// "civil registration general register office irishgenealogy.ie".
export function collectionKey(s) {
  return String(s ?? '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9.' ]+/g, ' ')
    .replace(/\.(?=\s|$)/g, ' ')
    .replace(/\b(the)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function archiveTerms(a) {
  const terms = [a.name, ...(Array.isArray(a.match) ? a.match : [])];
  return terms.map(collectionKey).filter(Boolean);
}

// The archive a collection belongs to, or null. A term that equals the whole
// collection wins; otherwise the longest term found inside the collection as
// whole words ("irishgenealogy.ie" inside "Civil registration … (irishgenealogy.ie)").
// At equal strength the archive listed first wins.
export function matchArchive(archives, collection) {
  const key = collectionKey(collection);
  if (!key) return null;
  let best = null;
  let bestScore = 0;
  for (const a of archives || []) {
    if (!a) continue;
    for (const t of archiveTerms(a)) {
      let score = 0;
      if (t === key) score = 100000;
      else if (` ${key} `.includes(` ${t} `)) score = t.length;
      if (score > bestScore) { best = a; bestScore = score; }
    }
  }
  return best;
}

// Where each source is cited: Map(source id -> { people: Set, events: [] }).
// A person counts for a source cited by their basic details (explicitly, or the
// default source when they cite none), a fact, a record, a "Life in dates" entry
// or their marriage. Events count separately (history on the timeline).
export function citations(tree) {
  const meta = tree.meta || {};
  const out = new Map();
  const at = (id) => {
    if (!out.has(id)) out.set(id, { people: new Set(), events: [] });
    return out.get(id);
  };
  const cite = (ids, pid) => { for (const id of ids || []) if (id) at(id).people.add(pid); };
  for (const p of tree.people || []) {
    cite([p.source || meta.defaultSource], p.id);
    for (const f of p.facts || []) cite(f.sources, p.id);
    for (const r of p.records || []) cite(r.sources, p.id);
    for (const e of p.timeline || []) cite(e.sources, p.id);
  }
  for (const u of tree.unions || []) {
    for (const pid of u.partners || []) {
      if (u.marriage) cite(u.marriage.sources, pid);
      if (u.source) cite([u.source], pid);
    }
  }
  for (const e of tree.events || []) {
    for (const id of e.sources || []) {
      at(id).events.push(e);
      if (e.kind === 'family') for (const pid of e.people || []) at(id).people.add(pid);
    }
  }
  return out;
}

const dateKey = (s) => {
  const d = parseDate(s);
  return d ? d.year * 10000 + (d.month || 0) * 100 + (d.day || 0) : Infinity;
};

// Everything the page needs, in order:
//   used:    archives with at least one source, the family's own first (the
//            archive holding meta.defaultSource), then by `order`, then by
//            number of sources, most first
//   notYet:  archives with no source yet ("Not yet used")
//   unmatched: sources whose collection matches no archive
// Each used archive: { archive, records: [{ source, people: [ids], events }], count, family }.
// People are in tree order; a person who is living keeps their place (the page
// shows them by first name only, as everywhere on the site).
export function groupSources(tree) {
  const archives = (Array.isArray(tree.archives) ? tree.archives : []).filter((a) => a && a.id);
  const cites = citations(tree);
  const order = new Map((tree.people || []).map((p, i) => [p.id, i]));
  const byArchive = new Map(archives.map((a) => [a.id, []]));
  const unmatched = [];
  for (const s of tree.sources || []) {
    const a = matchArchive(archives, s.collection);
    const c = cites.get(s.id) || { people: new Set(), events: [] };
    const rec = { source: s, people: [...c.people].filter((id) => order.has(id)).sort((x, y) => order.get(x) - order.get(y)), events: c.events };
    if (a) byArchive.get(a.id).push(rec);
    else unmatched.push(rec);
  }
  const famSource = (tree.sources || []).find((s) => s.id === tree.meta?.defaultSource);
  const famArchive = famSource ? matchArchive(archives, famSource.collection) : null;
  const used = [];
  const notYet = [];
  archives.forEach((a, i) => {
    const records = byArchive.get(a.id);
    records.sort((x, y) => dateKey(x.source.date) - dateKey(y.source.date) || String(x.source.title).localeCompare(String(y.source.title)));
    if (records.length) used.push({ archive: a, records, count: records.length, family: a === famArchive, index: i });
    else notYet.push(a);
  });
  const ord = (a) => (typeof a.order === 'number' ? a.order : Infinity);
  used.sort((x, y) => (y.family - x.family) || (ord(x.archive) - ord(y.archive)) || (y.count - x.count) || (x.index - y.index));
  notYet.sort((x, y) => ord(x) - ord(y));
  return { used, notYet, unmatched };
}

// A source title as the site may show it: a living person's full name becomes
// their first name, as everywhere else ("Family memory passed on by Ann Smith"
// -> "… by Ann"). Straight and curly apostrophes are treated alike.
export function privateTitle(tree, title) {
  let out = String(title ?? '');
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/['’]/g, "['’]");
  for (const p of tree.people || []) {
    if (!isLiving(p) || !p.surname) continue;
    const first = String(p.given || p.known || '').trim().split(/\s+/)[0];
    if (!first) continue;
    const givens = [...new Set([p.given, p.known, first].filter(Boolean).map((g) => String(g).trim()))].sort((a, b) => b.length - a.length);
    for (const g of givens) out = out.replace(new RegExp(`\\b${esc(g)}\\s+${esc(p.surname)}\\b`, 'g'), first);
  }
  return out;
}

// The Sources page deep link for one fact, entry or record: "#/sources/<archive>?s=<source>",
// opening that archive with the record marked. The first of its sources that the page can
// open (one whose collection matches an archive) is used; null when none can.
export function sourceHref(archiveOf, sources) {
  for (const id of Array.isArray(sources) ? sources : []) {
    const a = archiveOf?.get(id);
    if (a) return `#/sources/${encodeURIComponent(a)}?s=${encodeURIComponent(id)}`;
  }
  return null;
}

// Map(source id -> archive id), for "About this source" links.
export function archiveIndex(tree) {
  const archives = (Array.isArray(tree.archives) ? tree.archives : []).filter((a) => a && a.id);
  const out = new Map();
  for (const s of tree.sources || []) {
    const a = matchArchive(archives, s.collection);
    if (a) out.set(s.id, a.id);
  }
  return out;
}

// The key records, oldest first:
//   - sources marked "key": true;
//   - the main source (the first listed) of each fact marked key for the people
//     in `lineIds` (the reader's own line; everyone when no line is given);
//   - the sources of each marriage marked key, and, on the line, of each
//     marriage between two people of the line (the couples the line runs through).
// Family papers are left out (they are the starting point, shown above them), as
// are candidates (rated uncertain) and living people. "key": false on a source
// keeps it out.
export function keySources(tree, { lineIds = null, familyArchiveId = null } = {}) {
  const archives = (Array.isArray(tree.archives) ? tree.archives : []).filter((a) => a && a.id);
  const sources = new Map((tree.sources || []).map((s) => [s.id, s]));
  const meta = tree.meta || {};
  const ids = new Set();
  const onLine = (pid) => !lineIds || lineIds.has(pid);
  const living = new Set((tree.people || []).filter(isLiving).map((p) => p.id));
  for (const p of tree.people || []) {
    if (!onLine(p.id) || living.has(p.id)) continue;
    for (const f of p.facts || []) if (f.key && f.rating !== 'uncertain' && (f.sources || [])[0]) ids.add(f.sources[0]);
  }
  for (const u of tree.unions || []) {
    const m = u.marriage;
    const partners = u.partners || [];
    if (!m || m.rating === 'uncertain' || m.rating === 'family' || partners.some((x) => living.has(x))) continue;
    const lineCouple = !!lineIds && partners.length === 2 && partners.every(onLine);
    if (!(m.key && partners.some(onLine)) && !lineCouple) continue;
    for (const s of m.sources || []) ids.add(s);
  }
  for (const s of tree.sources || []) if (s.key === true) ids.add(s.id);
  const isFamily = (s) => {
    if (s.id === meta.defaultSource || /^family papers$/i.test(s.collection || '')) return true;
    const a = familyArchiveId && matchArchive(archives, s.collection);
    return !!a && a.id === familyArchiveId;
  };
  return [...ids].map((id) => sources.get(id))
    .filter((s) => s && s.key !== false && (s.key === true || !isFamily(s)))
    .sort((a, b) => dateKey(a.date) - dateKey(b.date) || String(a.title).localeCompare(String(b.title)));
}
