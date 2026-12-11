// "For you to decide": open questions derived from tree.json. Pure: no DOM, so
// node:test can check it. Nothing here is a hand-kept list; every question
// comes from a rule below (documented in data/SCHEMA.md).
//
// A question is open until a `decision` is recorded on it:
//   1. any fact or record rated `uncertain`;
//   2. a record-based fact (rated confirmed or probable, citing a source that is
//      not the family's own document) that contradicts the family's version:
//        - a birth or death date whose year differs from `born`/`died` (or, when
//          both give them, whose month or day differs). A record that only adds
//          a day and month to the family's year is not a disagreement. A family
//          date marked "about" allows two years either way; "before"/"after"
//          are respected; record dates that are themselves estimates (c.) are
//          never counted;
//        - a "Registered as" / "Baptised as" / "Named as" fact whose forenames
//          differ from `given` (extra middle names and spelling variants such as
//          Phillip/Philip are not differences);
//        - a fact whose `note` says what the family document says
//          ("the 2023 document says …", "the document gives …");
//   3. any fact or record with an explicit `question`;
//   4. every entry in the top-level `questions[]`.
// A `questions[]` entry with `kind: "looking"` is not for deciding: it is an open
// research question anyone in the family might help with ("Still looking for").
// It comes back with kind 'looking' and is kept out of every "to decide" count
// (openByPerson skips it; main.js keeps it in app.looking, not app.questions).
// Facts and records of living people are not shown on the site, so they never
// produce questions. Wording never says a candidate is right.

import { formatDate, isLiving, nameParts, parseDate } from './model.js';

const NAME_LABEL_RE = /^(registered|baptised|baptized|christened|recorded|named) as$/i;
const DOC_SAYS_RE = /\b(?:\d{4} )?(?:family )?document (?:says|said|gives|gave|calls|has|names)\b/i;

// The family's own document: meta.defaultSource and any source whose
// collection is "Family papers" (e.g. the 2023 addendum).
export function familySourceIds(model) {
  const ids = new Set([model.meta?.defaultSource].filter(Boolean));
  for (const s of model.sources.values()) if (/^family papers$/i.test(s.collection || '')) ids.add(s.id);
  return ids;
}

export function citesRecord(item, family) {
  const src = item.sources || [];
  return src.some((s) => !family.has(s));
}

const nameKey = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[^a-z]/g, '').replace(/(.)\1+/g, '$1');

// Forenames differ when a name present in both, at the same position, differs.
export function forenamesDiffer(familyGiven, recordName) {
  const a = String(familyGiven || '').trim().split(/\s+/).filter(Boolean).map(nameKey);
  const b = String(recordName || '').trim().split(/\s+/).filter(Boolean).map(nameKey);
  if (!a.length || !b.length) return false;
  // A short form of the same name (Dan / Daniel) adds detail rather than contradicting.
  const same = (x, y) => x === y || (Math.min(x.length, y.length) >= 3 && (x.startsWith(y) || y.startsWith(x)));
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (!same(a[i], b[i])) return true;
  return false;
}

// Does a record's date contradict the family's date? Added precision is not a contradiction.
export function datesDisagree(familyDate, recordDate) {
  const f = parseDate(familyDate);
  const r = parseDate(recordDate);
  if (!f || !r || r.qualifier) return false;
  if (f.qualifier === 'about') return Math.abs(f.year - r.year) > 2;
  if (f.qualifier === 'before') return r.year > f.year;
  if (f.qualifier === 'after') return r.year < f.year;
  if (f.year !== r.year) return true;
  if (f.month && r.month && f.month !== r.month) return true;
  if (f.day && r.day && f.day !== r.day) return true;
  return false;
}

const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function pronoun(p, kind) {
  const s = p?.sex;
  if (kind === 'obj') return s === 'm' ? 'him' : s === 'f' ? 'her' : 'them';
  return s === 'm' ? 'his' : s === 'f' ? 'her' : 'their';
}

const TYPE_NOUN = { birth: 'birth', baptism: 'baptism', death: 'death', burial: 'burial', marriage: 'marriage' };

// What the record says, in one line: date, place, value.
export function recordSummary(item) {
  const bits = [];
  if (item.date) bits.push(formatDate(item.date));
  if (item.place) bits.push(item.place);
  if (item.value) bits.push(item.value);
  if (!bits.length && item.title) bits.push(item.title);
  if (item.citation && !item.value) bits.push(item.citation);
  return bits.join('. ').replace(/\.\./g, '.');
}

function docName(model, yours) {
  if (yours) return 'your document';
  const src = model.sources.get(model.meta?.defaultSource);
  const year = /\d{4}/.exec(src?.date || '')?.[0];
  return year ? `the ${year} document` : 'the family document';
}
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// opts.yourDocument: word questions to the person who compiled the document ("Your document says …").
export function deriveQuestions(model, { yourDocument = false } = {}) {
  const family = familySourceIds(model);
  const doc = docName(model, yourDocument);
  const out = [];
  const ids = new Set();
  const uniqueId = (base) => {
    let id = slug(base);
    let n = 2;
    while (ids.has(id)) id = `${slug(base)}-${n++}`;
    ids.add(id);
    return id;
  };

  for (const p of model.people.values()) {
    if (isLiving(p)) continue;
    const given = nameParts(p).given;
    const first = given.split(' ')[0];
    for (const [i, f] of (p.facts || []).entries()) {
      let kind = null;
      let text = '';
      const fromRecord = (f.rating === 'confirmed' || f.rating === 'probable') && citesRecord(f, family);
      if (f.rating === 'uncertain') {
        kind = 'uncertain';
        if (TYPE_NOUN[f.type]) text = `Is this ${first}’s ${TYPE_NOUN[f.type]}?`;
        else if (f.type === 'census') text = `Is this ${first} in the ${parseDate(f.date)?.year || ''} census?`.replace('  ', ' ');
        else text = `Is this record about ${first}?`;
      } else if (fromRecord && (f.type === 'birth' || f.type === 'death') && datesDisagree(f.type === 'birth' ? p.born : p.died, f.date)) {
        kind = 'date';
        text = `${cap(doc)} says ${formatDate(f.type === 'birth' ? p.born : p.died)}. A ${f.type} record says ${formatDate(f.date)}. Which is right?`;
      } else if (fromRecord && f.type === 'other' && NAME_LABEL_RE.test((f.label || '').trim())) {
        const recName = String(f.value || '').split(/[.,;(]/)[0].trim();
        if (forenamesDiffer(p.given, recName)) {
          kind = 'name';
          text = `${cap(doc)} calls ${pronoun(p, 'obj')} ${p.given}. The record names ${pronoun(p, 'obj')} ${recName}. Which is right?`;
        }
      }
      if (!kind && fromRecord && DOC_SAYS_RE.test(`${f.note || ''} ${f.value || ''}`)) {
        kind = 'note';
        text = `A record here does not quite agree with ${doc} about ${first}. Which is right?`;
      }
      if (f.question) { kind = kind || 'asked'; text = f.question; }
      if (!kind) continue;
      out.push({
        id: uniqueId(`${p.id}-${f.type}-${f.date || (f.sources || [])[0] || i}`),
        kind, personId: p.id, people: [p.id], text,
        about: f.label || (f.type === 'other' ? 'Detail' : cap(f.type)),
        says: recordSummary(f), rating: f.rating, note: f.note || '', sources: f.sources || [],
        records: linkedRecords(p, f), decision: f.decision || null, decided: !!f.decision,
        where: { personId: p.id, fact: i }, fact: f,
      });
    }
    for (const [i, r] of (p.records || []).entries()) {
      if (r.rating !== 'uncertain' && !r.question) continue;
      // A record backing a fact that already asks the question is not asked twice.
      if (!r.question && out.some((q) => q.personId === p.id && q.records.includes(r))) continue;
      out.push({
        id: uniqueId(`${p.id}-record-${r.date || (r.sources || [])[0] || i}`),
        kind: r.question ? 'asked' : 'uncertain', personId: p.id, people: [p.id],
        text: r.question || `Is this record about ${first}?`,
        about: r.title || 'Record', says: recordSummary(r), rating: r.rating, note: r.note || '', sources: r.sources || [],
        records: [r], decision: r.decision || null, decided: !!r.decision, where: { personId: p.id, record: i }, record: r,
      });
    }
  }
  for (const [i, q] of (model.tree?.questions || []).entries()) {
    const people = (q.people || []).filter((id) => model.get(id));
    const looking = q.kind === 'looking';
    out.push({
      id: uniqueId(q.id || `question-${i + 1}`),
      kind: looking ? 'looking' : 'asked', personId: people[0] || null, people, text: q.text || '',
      ...(looking ? { helps: q.helps || '' } : {}),
      about: 'Question', says: q.detail || '', rating: null, note: '', sources: q.sources || [], records: [],
      decision: q.decision || null, decided: !!q.decision, where: { question: i }, added: q.added || null,
    });
  }
  return out;
}

function linkedRecords(p, f) {
  const src = new Set(f.sources || []);
  return (p.records || []).filter((r) => (r.sources || []).some((s) => src.has(s)));
}

// Open questions per person: Map(personId -> [questions]).
export function openByPerson(questions) {
  const map = new Map();
  for (const q of questions) {
    if (q.decided || q.kind === 'looking') continue;
    for (const id of q.people) {
      if (!map.has(id)) map.set(id, []);
      map.get(id).push(q);
    }
  }
  return map;
}

// Split the derived list: questions to decide, and "Still looking for" items.
export function splitQuestions(all) {
  return { decide: all.filter((q) => q.kind !== 'looking'), looking: all.filter((q) => q.kind === 'looking') };
}

// The answers a question takes: "Still looking for" items only "I know something about this".
export const answersFor = (q) => (q?.kind === 'looking' ? ['note'] : ['yes', 'no', 'note']);

// The words of an answer, as shown and as sent.
export const ANSWERS = {
  yes: { label: 'Yes, that’s right', mail: 'Yes, that’s right.', short: 'Yes' },
  no: { label: 'No, that’s not right', mail: 'No, that’s not right.', short: 'No' },
  note: { label: 'I know something about this', mail: 'I know something about this:', short: 'you know something about this' },
};

// The answer buttons are icons (tick, cross, pencil) with the words as tooltip and spoken label.
// A question that takes only a note keeps its words: a lone pencil would say too little.
const ANSWER_ICONS = {
  yes: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  no: '<path d="M6.5 6.5l11 11M17.500 6.5l-11 11"/>',
  note: '<path d="M4 20l1-4.500L16.500 4l3.500 3.500L8.500 19 4 20z"/><path d="M14 6.500l3.500 3.500"/>',
};
export function answerFace(q, a) {
  const svg = `<svg viewBox="0 0 24 24" aria-hidden="true">${ANSWER_ICONS[a]}</svg>`;
  const alone = answersFor(q).length === 1;
  return { alone, inner: alone ? `${svg}${ANSWERS[a].label}` : svg, attrs: alone ? '' : ` aria-label="${ANSWERS[a].label}" title="${ANSWERS[a].label}"` };
}

// How many steps apart two people are (parent, child or partner links); for ordering.
export function familyDistances(model, fromId) {
  const dist = new Map([[fromId, 0]]);
  const queue = [fromId];
  while (queue.length) {
    const cur = queue.shift();
    const next = [...model.parentsOf(cur), ...model.childrenOf(cur), ...model.partnersOf(cur).map((x) => x.id)];
    for (const n of next) if (!dist.has(n)) { dist.set(n, dist.get(cur) + 1); queue.push(n); }
  }
  return dist;
}

export function decisionText(d) {
  if (!d) return '';
  const what = d.answer === 'yes' ? 'Yes, that’s right' : d.answer === 'no' ? 'No, that’s not right' : 'A note';
  return what;
}

