// The family model: indexes over tree.json plus the small helpers every view
// needs (names, dates, privacy). Pure: no DOM, so node:test can load it.

export const RATINGS = ['confirmed', 'probable', 'uncertain', 'family'];

// Plain words for each evidence rating. Shown next to every fact so nobody
// has to look up a legend.
export const RATING_WORDS = {
  confirmed: { short: 'Record ✓', label: 'Confirmed by a record' },
  probable: { short: 'Likely', label: 'Probably right' },
  uncertain: { short: 'Unsure', label: 'Not yet certain' },
  family: { short: 'As told', label: 'As told by the family' },
};

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December'];

// Accepted date strings: "1876", "1876-03", "1876-03-12", each optionally
// prefixed by "c." (about), "bef." (before) or "aft." (after).
export const DATE_RE = /^(c\.|bef\.|aft\.)?\s?(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/;

export function parseDate(s) {
  if (s == null || s === '') return null;
  const m = DATE_RE.exec(String(s).trim());
  if (!m) return null;
  const [, q, y, mo, d] = m;
  return {
    qualifier: q === 'c.' ? 'about' : q === 'bef.' ? 'before' : q === 'aft.' ? 'after' : null,
    year: Number(y),
    month: mo ? Number(mo) : null,
    day: d ? Number(d) : null,
  };
}

export function yearOf(s) {
  const d = parseDate(s);
  return d ? d.year : null;
}

// Long form for the person page: "9 November 2022", "about 1818".
export function formatDate(s) {
  const d = parseDate(s);
  if (!d) return s ? String(s) : '';
  let out = String(d.year);
  if (d.month) out = `${MONTHS[d.month - 1]} ${out}`;
  if (d.day) out = `${d.day} ${out}`;
  return d.qualifier ? `${d.qualifier} ${out}` : out;
}

// Compact form for narrow columns, never wrapped: "17 Nov 1901", "Nov 1901", "1901".
export function formatDateShort(s) {
  const d = parseDate(s);
  if (!d) return s ? String(s) : '';
  let out = String(d.year);
  if (d.month) out = `${MONTHS[d.month - 1].slice(0, 3)} ${out}`;
  if (d.day) out = `${d.day} ${out}`;
  return d.qualifier ? `${d.qualifier === 'about' ? 'c.' : d.qualifier} ${out}` : out;
}

// Short form for tree cards and lists: "c.1818", "1876".
export function shortYear(s) {
  const d = parseDate(s);
  if (!d) return '';
  const q = d.qualifier === 'about' ? 'c.' : d.qualifier === 'before' ? 'bef.' : d.qualifier === 'after' ? 'aft.' : '';
  return q + d.year;
}

export function isLiving(p) {
  if (!p) return false;
  if (p.living === true) return true;
  if (p.living === false || p.died) return false;
  const y = yearOf(p.born);
  return y != null && y > 1926;
}

const firstWord = (s) => (s || '').trim().split(/\s+/)[0] || '';

// Names are stored with straight apostrophes; show the typographic one.
export const typo = (s) => (s == null ? s : String(s).replace(/'/g, '\u2019'));
// Notes and quotations: curly double quotes as well.
export const smartQuotes = (s) => (s == null ? s : typo(s).replace(/"([^"]*)"/g, '\u201c$1\u201d'));

// The name as shown. Living people get their first name only.
export function displayName(p) {
  if (!p) return 'Unknown';
  if (isLiving(p)) return typo(firstWord(p.given) || p.known || 'Unknown');
  return typo([p.given, p.surname].filter(Boolean).join(' ') || p.known || 'Unknown');
}

export function nameParts(p) {
  if (isLiving(p)) return { given: typo(firstWord(p.given) || p.known || 'Unknown'), surname: '' };
  return { given: typo(p.given || p.known || 'Unknown'), surname: typo(p.surname || '') };
}

export function initials(p) {
  const { given, surname } = nameParts(p);
  const a = given ? [...given][0] : '';
  const b = surname ? [...surname.replace(/^O[’']|^Mc|^Mac/, (m) => m[0])][0] : '';
  return (a + (b || '')).toUpperCase();
}

// "1876–1954", "b. 1951", "c.1818–1867", "–1867", "".
export function lifeYears(p) {
  const b = shortYear(p.born);
  if (isLiving(p)) return b ? `born ${b}` : '';
  const d = shortYear(p.died);
  if (b && d) return `${b}–${d}`;
  if (b) return `born ${b}`;
  if (d) return `died ${d}`;
  return '';
}

export function normalise(s) {
  return (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[’']/g, '');
}

export function buildModel(tree) {
  const meta = tree.meta || {};
  const people = new Map();
  for (const p of tree.people || []) people.set(p.id, p);
  const unions = new Map();
  const unionsOf = new Map();
  const parentUnion = new Map();
  for (const u of tree.unions || []) {
    unions.set(u.id, u);
    for (const pid of u.partners || []) {
      if (!unionsOf.has(pid)) unionsOf.set(pid, []);
      unionsOf.get(pid).push(u);
    }
    for (const c of u.children || []) if (!parentUnion.has(c)) parentUnion.set(c, u);
  }
  const sources = new Map((tree.sources || []).map((s) => [s.id, s]));
  const order = new Map((tree.people || []).map((p, i) => [p.id, i]));

  const model = {
    tree, meta, people, unions, unionsOf, parentUnion, sources, order,
    get(id) { return people.get(id); },
    parentsOf(id) {
      const u = parentUnion.get(id);
      return u ? [...u.partners].filter((x) => people.has(x)) : [];
    },
    unionsFor(id) { return unionsOf.get(id) || []; },
    partnersOf(id) {
      const out = [];
      for (const u of unionsOf.get(id) || []) {
        for (const p of u.partners) if (p !== id) out.push({ id: p, union: u });
      }
      return out;
    },
    childrenOf(id) {
      const out = [];
      for (const u of unionsOf.get(id) || []) for (const c of u.children || []) if (!out.includes(c)) out.push(c);
      return out;
    },
    // Full and half siblings (children of any union of either parent).
    siblingsOf(id) {
      const out = [];
      const u = parentUnion.get(id);
      if (!u) return out;
      for (const c of u.children) if (c !== id && !out.includes(c)) out.push(c);
      for (const parent of u.partners) {
        for (const pu of unionsOf.get(parent) || []) {
          if (pu === u) continue;
          for (const c of pu.children) if (c !== id && !out.includes(c)) out.push(c);
        }
      }
      return out;
    },
    sexWord(id, m, f, n) {
      const s = people.get(id)?.sex;
      return s === 'm' ? m : s === 'f' ? f : n;
    },
  };
  return model;
}

// Every ancestor with the number of generations up: Map(id -> distance).
export function ancestorDistances(model, id) {
  const dist = new Map([[id, 0]]);
  const queue = [id];
  while (queue.length) {
    const cur = queue.shift();
    for (const p of model.parentsOf(cur)) {
      if (!dist.has(p)) { dist.set(p, dist.get(cur) + 1); queue.push(p); }
    }
  }
  return dist;
}

// Every ancestor chain from the given person up to a person with no parents.
// Returned top-down (earliest first), longest first.
export function ancestorLines(model, id) {
  const lines = [];
  const walk = (cur, path) => {
    const parents = model.parentsOf(cur);
    if (!parents.length) { lines.push([cur, ...path]); return; }
    for (const p of parents) if (!path.includes(p)) walk(p, [cur, ...path]);
  };
  walk(id, []);
  lines.sort((a, b) => b.length - a.length);
  return lines;
}

// Number of generations in the longest parent-to-child chain in the data.
export function generationCount(model) {
  const memo = new Map();
  const depth = (id, seen = new Set()) => {
    if (memo.has(id)) return memo.get(id);
    if (seen.has(id)) return 0;
    seen.add(id);
    let best = 1;
    for (const c of model.childrenOf(id)) best = Math.max(best, 1 + depth(c, seen));
    memo.set(id, best);
    return best;
  };
  let max = 0;
  for (const id of model.people.keys()) max = Math.max(max, depth(id));
  return max;
}

// Facts for one person: what the data states, each with a rating and sources.
// born/died/occupation give the family's version; entries in `facts` add
// detail. A record that disagrees is listed beside the family's version.
export function factsFor(model, p) {
  const meta = model.meta;
  const defRating = meta.defaultRating || 'family';
  const defSources = [p.source || meta.defaultSource].filter(Boolean);
  const out = [];
  const extra = Array.isArray(p.facts) ? p.facts : [];
  const has = (type) => extra.some((f) => f.type === type);
  if (p.born) out.push({ type: 'birth', label: 'Born', date: p.born, place: has('birth') ? null : p.birthPlace, rating: p.bornRating || defRating, sources: defSources });
  else if (p.birthPlace) out.push({ type: 'birth', label: 'Born', place: p.birthPlace, rating: defRating, sources: defSources });
  if (p.died) out.push({ type: 'death', label: 'Died', date: p.died, place: has('death') ? null : p.deathPlace, rating: p.diedRating || defRating, sources: defSources });
  else if (p.deathPlace) out.push({ type: 'death', label: 'Died', place: p.deathPlace, rating: defRating, sources: defSources });
  if (p.occupation) out.push({ type: 'occupation', label: 'Occupation', value: p.occupation, rating: defRating, sources: defSources });
  for (const f of extra) {
    out.push({
      type: f.type || 'other',
      label: f.label || FACT_LABELS[f.type] || 'Fact',
      date: f.date, place: f.place, value: f.value, note: f.note,
      rating: RATINGS.includes(f.rating) ? f.rating : defRating,
      sources: f.sources || [],
      origin: f, // the fact as written in tree.json (questions point at it)
    });
  }
  // Birth and baptism first, death and burial last; everything between in date
  // order, undated facts after the dated ones.
  const band = { birth: 0, baptism: 1, death: 10, burial: 11 };
  const when = (f) => { const d = parseDate(f.date); return d ? d.year * 10000 + (d.month || 0) * 100 + (d.day || 0) : Infinity; };
  return out.map((f, i) => ({ f, i })).sort((a, b) => ((band[a.f.type] ?? 5) - (band[b.f.type] ?? 5)) || ((band[a.f.type] ?? 5) === 5 ? when(a.f) - when(b.f) : 0) || a.i - b.i).map((x) => x.f);
}

export const FACT_LABELS = {
  birth: 'Born', baptism: 'Baptised', death: 'Died', burial: 'Buried', marriage: 'Married',
  residence: 'Lived at', occupation: 'Occupation', census: 'Census', emigration: 'Emigrated', other: 'Fact',
};

// The rating to show beside a person's years on a tree card: the best rating
// among birth/death facts that agree with the years shown, else the default.
export function yearsRating(model, p) {
  const def = model.meta.defaultRating || 'family';
  if (!p.born && !p.died) return null;
  const facts = Array.isArray(p.facts) ? p.facts : [];
  const ratings = [];
  for (const [type, val] of [['birth', p.born], ['death', p.died]]) {
    if (!val) continue;
    const y = yearOf(val);
    const matching = facts.filter((f) => f.type === type && yearOf(f.date) === y && RATINGS.includes(f.rating)).map((f) => f.rating);
    const ownRating = type === 'birth' ? p.bornRating : p.diedRating;
    const best = [...matching, ownRating || def].sort((a, b) => RATINGS.indexOf(a) - RATINGS.indexOf(b))[0];
    ratings.push(best);
  }
  // The weakest of the two governs what the card claims.
  return ratings.sort((a, b) => RATINGS.indexOf(b) - RATINGS.indexOf(a))[0];
}
