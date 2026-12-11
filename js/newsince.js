// "New since the 2023 document": which people research has added, and which
// people from the document now have something found in a record. Pure: no
// DOM, so node:test can check it. Derived from the data, never a list.
//
// New person: the person has `added`, or their own `source` is not the family's
//   document (familySourceIds: meta.defaultSource and "Family papers" sources).
// New information: a person from the document, not living, with at least one
//   fact or record citing a source other than the family's document, or a
//   union of theirs whose `marriage` cites one. Living people show only first
//   name, birth year and family, so records never make them "new information".

import { isLiving } from './model.js';
import { citesRecord, familySourceIds } from './questions.js';

const WORDS = {
  birth: ['birth', 'births'], baptism: ['baptism', 'baptisms'], marriage: ['marriage', 'marriages'],
  death: ['death', 'deaths'], burial: ['burial', 'burials'], census: ['census return', 'census returns'],
  residence: ['address', 'addresses'], occupation: ['occupation', 'occupations'],
  emigration: ['emigration', 'emigrations'], other: ['other detail', 'other details'], record: ['record', 'records'],
};
const ORDER = ['birth', 'baptism', 'marriage', 'death', 'burial', 'census', 'residence', 'occupation', 'emigration', 'other', 'record'];
const NUM = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];

function joinWords(list) {
  if (list.length <= 1) return list.join('');
  return `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
}

// "Birth, marriage, two census returns and three occupations"
export function foundPhrase(counts) {
  const parts = [];
  for (const k of ORDER) {
    const n = counts[k] || 0;
    if (!n) continue;
    const [one, many] = WORDS[k] || [k, `${k}s`];
    parts.push(n === 1 ? one : `${NUM[n] || n} ${many}`);
  }
  if (!parts.length) return '';
  const s = joinWords(parts);
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// Map(personId -> { state: 'person' | 'info', facts, records, marriages, counts, line })
export function newSince(model) {
  const family = familySourceIds(model);
  const out = new Map();
  for (const p of model.people.values()) {
    const isNew = !!p.added || (!!p.source && !family.has(p.source));
    if (isNew) {
      const src = model.sources.get(p.source);
      out.set(p.id, {
        state: 'person', facts: [], records: [], marriages: [], counts: {}, candidates: 0,
        line: src ? `Found in: ${src.title}` : 'Added by research',
      });
      continue;
    }
    if (isLiving(p)) continue;
    // Candidates (uncertain) are not "found": they are questions (questions.js).
    const facts = (p.facts || []).filter((f) => f.rating !== 'uncertain' && citesRecord(f, family));
    const candidates = (p.facts || []).filter((f) => f.rating === 'uncertain' && citesRecord(f, family)).length
      + (p.records || []).filter((r) => r.rating === 'uncertain').length;
    const factSources = new Set(facts.flatMap((f) => f.sources || []));
    const records = (p.records || []).filter((r) => r.rating !== 'uncertain' && (!(r.sources || []).length || citesRecord(r, family)));
    const marriages = model.unionsFor(p.id).filter((u) => u.marriage && citesRecord(u.marriage, family));
    if (!facts.length && !records.length && !marriages.length) continue;
    const counts = {};
    const once = new Set(['birth', 'baptism', 'death', 'burial']); // one of each per person, however many records
    for (const f of facts) {
      const k = WORDS[f.type] ? f.type : 'other';
      counts[k] = once.has(k) ? 1 : (counts[k] || 0) + 1;
    }
    if (!counts.marriage && marriages.length) counts.marriage = marriages.length;
    // Records that back no fact count on their own.
    const lone = records.filter((r) => !(r.sources || []).some((s) => factSources.has(s)) && !marriages.some((u) => (u.marriage.sources || []).some((s) => (r.sources || []).includes(s))));
    if (lone.length) counts.record = lone.length;
    if (!Object.keys(counts).length) continue;
    out.set(p.id, { state: 'info', facts, records, marriages, counts, candidates, line: `${foundPhrase(counts)} found` });
  }
  return out;
}

export function newCounts(map) {
  let person = 0;
  let info = 0;
  for (const v of map.values()) if (v.state === 'person') person++; else info++;
  return { person, info };
}
