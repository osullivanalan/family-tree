// Email links to the family's contact: "Know something more?" on every person,
// and the three answers to a "For you to decide" question. The address lives in
// tree.json (meta.contactEmail), so on the locked build it is inside the
// encrypted data. Pure: no DOM, so node:test can check it.

import { displayName, lifeYears } from './model.js';
import { ANSWERS } from './questions.js';

const MAX_URL = 1800;

// One encoder for every link: CRLF line breaks, everything percent-encoded.
// `variants` is a list of bodies (line arrays), longest first; the first that
// keeps the URL under MAX_URL is used.
function buildHref(email, subject, variants) {
  const to = encodeURIComponent(email).replace(/%40/g, '@');
  let last = null;
  for (const lines of variants) {
    const body = lines.join('\r\n');
    const href = `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    last = { href, body };
    if (href.length <= MAX_URL) return last;
  }
  return last;
}

// Shorten a quotation so a long record still fits in a link.
const clip = (s, n) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

function contact(model) {
  const email = model.meta?.contactEmail;
  return email ? { email, name: model.meta.contactName || 'the family' } : null;
}

// Returns null when no contact address is set.
//   { href, email, name, subject, body }
// `typed` ({ text, how, name }) fills the prompts with what someone already wrote in the form.
export function suggestMailto(model, id, { pageUrl = '', typed = null } = {}) {
  const c = contact(model);
  const p = model.get(id);
  if (!c || !p) return null;
  // Only what the site itself shows: living people get their first name and birth year.
  const shown = displayName(p);
  const years = lifeYears(p);
  const subject = `Family tree: ${shown} (${id})`;
  const lines = (withLink) => [
    `About: ${shown}${years ? `, ${years}` : ''}`,
    withLink && pageUrl ? `Page: ${pageUrl}` : `Person id in the tree: ${id}`,
    '',
    'What should be added or corrected?',
    typed?.text || '',
    '',
    'How do you know: were you told, or is there a document or photo?',
    typed?.how || '',
    '',
    `Your name: ${typed?.name || ''}`.trimEnd(),
    '',
    'You can attach photos or scans of documents to this email.',
  ];
  const out = buildHref(c.email, subject, [lines(true), lines(false)]);
  return { ...out, ...c, subject };
}

// One answer to a question. answer: 'yes' | 'no' | 'note'.
//   { href, email, name, subject, body }
// `typed` ({ text, name }) carries what someone already wrote in the form.
export function answerMailto(model, q, answer, { pageUrl = '', typed = null } = {}) {
  const c = contact(model);
  if (!c || !q || !ANSWERS[answer]) return null;
  const p = q.personId ? model.get(q.personId) : null;
  const shown = p ? displayName(p) : 'the family';
  const subject = `Family tree question ${q.id}: ${shown}`;
  const lines = (says, withLink) => [
    `Question (${q.id}) about ${shown}:`,
    q.text,
    ...(says ? ['', q.kind === 'looking' ? 'What the records show so far:' : 'What the record says:', `"${says}"`] : []),
    ...(withLink && pageUrl ? ['', `Page: ${pageUrl}`] : []),
    '',
    `My answer: ${ANSWERS[answer].mail}`,
    typed?.text || '',
    '',
    '',
    `Your name: ${typed?.name || ''}`.trimEnd(),
  ];
  const says = q.says || '';
  const out = buildHref(c.email, subject, [lines(says, true), lines(says, false), lines(clip(says, 400), false), lines(clip(says, 120), false)]);
  return { ...out, ...c, subject };
}

// A general address line for the home page.
export function generalMailto(model) {
  const c = contact(model);
  if (!c) return null;
  return buildHref(c.email, 'Family tree', [['']]).href.replace(/&body=$/, '');
}
