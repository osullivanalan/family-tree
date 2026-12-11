// "The world at the time": what was happening beyond the family, by year.
// Entries are tree.json events[] with "kind": "world" (see data/SCHEMA.md); they
// are never timeline entries of their own. The pages show a quiet marker on the
// first family entry of a year that has some, and a dialog lists them.
// Pure: no DOM, so node:test can load it.

import { isLiving, nameParts, parseDate, yearOf } from './model.js';
import { viewerLine } from './timeline.js';

export const WORLD_CATEGORIES = ['money', 'sport', 'ireland', 'world', 'railway', 'everyday'];
export const CATEGORY_WORDS = { money: 'Money', sport: 'Sport', ireland: 'Ireland', world: 'World', railway: 'Railway', everyday: 'Everyday' };
export const YEAR_RE = /^\d{4}$/;
export const SPAN_RE = /^(\d{4})-(\d{4})$/;

// The world events, tidied and in year order: [{ id, year, end, title, text, category, url, local }].
export function worldEvents(tree) {
  const out = [];
  for (const e of tree?.events || []) {
    if (!e || e.kind !== 'world' || !e.title || !YEAR_RE.test(String(e.date || ''))) continue;
    const year = Number(e.date);
    const span = SPAN_RE.exec(String(e.span || ''));
    const end = span && Number(span[2]) > year ? Number(span[2]) : year;
    out.push({
      id: e.id, year, end, title: e.title, text: e.text || '', url: e.url || '',
      category: WORLD_CATEGORIES.includes(e.category) ? e.category : 'world', local: e.local === true,
    });
  }
  return out.sort((a, b) => a.year - b.year || rank(a) - rank(b));
}

// Local first, then money, then the order of the category list.
export function rank(e) {
  return (e.local ? 0 : 10) + (e.category === 'money' ? 0 : 1 + WORLD_CATEGORIES.indexOf(e.category));
}

// Map(year -> events) in year order, plus the sorted list of years.
export function groupWorldByYear(events) {
  const byYear = new Map();
  for (const e of events) {
    if (!byYear.has(e.year)) byYear.set(e.year, []);
    byYear.get(e.year).push(e);
  }
  for (const list of byYear.values()) list.sort((a, b) => rank(a) - rank(b));
  return { byYear, years: [...byYear.keys()].sort((a, b) => a - b) };
}

// Events with a span that are still going on in a year they did not start in.
export function ongoingIn(events, year) {
  return events.filter((e) => e.year < year && e.end >= year);
}

// The years before and after, for wandering through time: { prev, next } (null at the ends).
export function adjacentYears(years, year) {
  let prev = null; let next = null;
  for (const y of years) {
    if (y < year) prev = y;
    else if (y > year && next == null) next = y;
  }
  return { prev, next };
}

// Only the chosen categories (all when `hidden` is empty).
export function filterCategories(events, hidden = []) {
  const off = new Set(hidden);
  return events.filter((e) => !off.has(e.category));
}

// Which timeline entries carry the year marker: the first entry of each year that
// has world events, in the order the page shows them. Returns Set(entry id).
export function markerEntries(entries, byYear) {
  const done = new Set();
  const out = new Set();
  for (const e of entries) {
    if (e.year == null || !byYear.has(e.year) || done.has(e.year)) continue;
    done.add(e.year);
    out.add(e.id);
  }
  return out;
}

// "Your story": each world year belongs to the chapter of the couple whose years had
// most recently begun (like historical events); before every chapter, to the first.
// chapters: [{ id, period }] in page order -> Map(chapter id -> [years]). A chapter that
// would send the reader back in time (its years begin before a chapter above it) gets
// none, so the "Meanwhile" lines read in date order down the page.
export function worldYearsByChapter(chapters, years) {
  const timed = [];
  let high = -Infinity;
  for (const c of chapters) {
    if (c.period == null || c.period < high) continue;
    high = c.period;
    timed.push(c);
  }
  const out = new Map(chapters.map((c) => [c.id, []]));
  if (!timed.length) return out;
  for (const y of years) {
    let target = timed[0];
    for (const c of timed) if (c.period <= y) target = c;
    out.get(target.id).push(y);
  }
  return out;
}

// The "Meanwhile" line: events in the given years that no marker shows.
//   -> { count, first, last, years, events (year order) } or null
export function meanwhile(years, byYear, markedYears) {
  const left = years.filter((y) => !markedYears.has(y));
  if (!left.length) return null;
  const events = left.flatMap((y) => byYear.get(y) || []);
  return { count: events.length, first: left[0], last: left[left.length - 1], years: left, events };
}

// The tease on a "Meanwhile" card: the few events that lead it. Local and money ones
// are picked first, then the earliest; the pick is shown in year order.
//   -> { shown: [...] (at most `max`, year order), more }
export function teasePick(events, max = 3) {
  const list = Array.isArray(events) ? events : [];
  const tier = (e) => (e.local ? 0 : e.category === 'money' ? 1 : 2);
  const pick = new Set([...list].sort((a, b) => tier(a) - tier(b) || a.year - b.year).slice(0, Math.max(0, max)));
  const shown = list.filter((e) => pick.has(e)).sort((a, b) => a.year - b.year);
  return { shown, more: list.length - shown.length };
}

// "The Easter Rising" -> "Easter Rising": a title made short enough for a tease.
export function teaseTitle(title) {
  const t = String(title || '').trim().replace(/[.;:]+$/, '');
  const short = t.replace(/^the\s+/i, '');
  return short ? short[0].toUpperCase() + short.slice(1) : t;
}

// The world events in someone's lifetime: those that overlap the years from birth to
// death. Local and money ones are picked first; the pick is then shown in year order.
//   -> { all: [...] (year order), shown: [...] (at most `cap`, year order), more }
export function lifetimeEvents(events, from, to, { cap = 8 } = {}) {
  if (from == null || to == null || to < from) return { all: [], shown: [], more: 0 };
  const all = events.filter((e) => e.year <= to && e.end >= from);
  const pick = [...all].sort((a, b) => rank(a) - rank(b) || a.year - b.year).slice(0, cap);
  const keep = new Set(pick);
  const shown = all.filter((e) => keep.has(e));
  return { all, shown, more: all.length - shown.length };
}

// The age line under the year in the dialog: who on the reader's direct line was
// alive that year, and how old. Ancestors who are not living by full years; living
// people only when they are the reader. Nearest generations first; at most `max`.
//   -> [{ id, kind: 'born' | 'died' | 'age', age, approx, you }]
export function ageFacts(model, viewerId, year, { max = 3 } = {}) {
  const line = viewerLine(model, viewerId);
  const dist = new Map(line.dist);
  if (!dist.has(viewerId)) dist.set(viewerId, 0);
  const out = [];
  for (const [id, d] of [...dist].sort((a, b) => a[1] - b[1])) {
    const p = model.get(id);
    if (!p) continue;
    const you = id === viewerId;
    if (isLiving(p) && !you) continue;
    const b = parseDate(p.born);
    if (!b) continue; // never built on an estimate
    const died = yearOf(p.died);
    if (b.year > year || (died != null && died < year)) continue;
    if (died == null && !isLiving(p)) continue; // no death recorded: alive or not is unknown
    const approx = !!b.qualifier;
    if (b.year === year) out.push({ id, kind: 'born', age: 0, approx, you, d });
    else if (died === year) out.push({ id, kind: 'died', age: year - b.year, approx, you, d });
    else out.push({ id, kind: 'age', age: year - b.year, approx, you, d });
  }
  // Births and deaths that year first (they are the striking ones), then the nearest.
  const weight = { born: 0, died: 1, age: 2 };
  return out.sort((a, b) => weight[a.kind] - weight[b.kind] || a.d - b.d).slice(0, max).map(({ d, ...x }) => x);
}

// "You turned 39; your father Terence turned 78." `rel(id)` gives "Your father".
export function ageLine(model, facts, rel) {
  if (!facts.length) return '';
  const parts = facts.map((f, i) => {
    const given = nameParts(model.get(f.id)).given;
    let who;
    if (f.you) who = i ? 'you' : 'You';
    else {
      const r = rel(f.id) || '';
      const lead = r && !/^you$/i.test(r) ? `${r} ` : '';
      who = `${lead}${given}`;
      who = i ? who.replace(/^Your /, 'your ') : who;
    }
    const were = f.you ? 'were' : 'was';
    if (f.kind === 'born') return `${who} ${were} born this year`;
    if (f.kind === 'died') return `${who} died this year`;
    return f.approx ? `${who} ${were} about ${f.age}` : `${who} turned ${f.age}`;
  });
  return `${parts.join('; ')}.`;
}
