// Sending a message from the in-page forms ("Know something more?" and the
// answers to "For you to decide"). Pure: no DOM, so node:test can check it.
//
// The provider sits behind one small adapter:
//   createSender(config).send({ subject, fields, replyTo, botcheck }) -> { ok, message }
// config is meta.form: { provider: 'web3forms', endpoint, accessKey }.
// 'mock' pretends to send and makes no network call (tests, and ?formtest=1).
// Another provider (Formspree, say) is one more entry in PROVIDERS.

import { displayName, lifeYears } from './model.js';
import { ANSWERS } from './questions.js';

const TIMEOUT_MS = 20000;

// Drop empty fields so the email is short.
const tidy = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v != null && String(v).trim() !== '').map(([k, v]) => [k, String(v).trim()]));

function who(model, personId) {
  const p = personId ? model.get(personId) : null;
  if (!p) return { shown: 'the family', label: '' };
  // Only what the site shows: living people are a first name and a birth year.
  const years = lifeYears(p);
  return { shown: displayName(p), label: `${displayName(p)}${years ? `, ${years}` : ''}` };
}

// "Know something more?" on a person page.
export function suggestMessage(model, id, { text = '', how = '', name = '', email = '', pageUrl = '' } = {}) {
  const { shown, label } = who(model, id);
  return {
    subject: `Family tree: ${shown} (${id})`,
    replyTo: email.trim(),
    fields: tidy({ name, about: label, person_id: id, message: text, how_do_you_know: how, page: pageUrl }),
  };
}

// One answer to a question. answer: 'yes' | 'no' | 'note'.
export function answerMessage(model, q, answer, { text = '', name = '', pageUrl = '' } = {}) {
  const ids = q.people?.length ? q.people : [q.personId].filter(Boolean);
  const { shown, label } = who(model, ids[0]);
  return {
    subject: `Family tree question ${q.id}: ${shown}${ids.length ? ` (${ids.join(', ')})` : ''}`,
    replyTo: '',
    fields: tidy({
      name, answer: ANSWERS[answer]?.mail, message: text,
      question_id: q.id, question: q.text, record_says: q.says, about: label, person_id: ids.join(', '), page: pageUrl,
    }),
  };
}

// Web3Forms: a form post to the endpoint; the reply is JSON { success, message }.
export function web3formsPayload(config, { subject, fields = {}, replyTo = '' }) {
  return {
    access_key: config.accessKey,
    subject,
    from_name: fields.name ? `${fields.name} (family tree)` : 'Family tree',
    ...(replyTo ? { replyto: replyTo } : {}),
    botcheck: false,
    ...fields,
  };
}

async function postJson(fetchFn, url, body) {
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), TIMEOUT_MS) : null;
  try {
    const res = await fetchFn(url, {
      method: 'POST',
      // Sent as an ordinary form post, not JSON: a JSON post makes the browser ask
      // the service's permission first (an OPTIONS request), which Web3Forms refuses.
      headers: { Accept: 'application/json' },
      body: new URLSearchParams(Object.entries(body).filter(([, v]) => v !== false && v != null).map(([k, v]) => [k, String(v)])),
      signal: ctrl?.signal,
    });
    let json = {};
    try { json = await res.json(); } catch { /* not JSON */ }
    return { res, json };
  } finally { if (timer) clearTimeout(timer); }
}

export const PROVIDERS = {
  web3forms: {
    async send(config, msg, { fetch: fetchFn }) {
      try {
        const { res, json } = await postJson(fetchFn, config.endpoint, web3formsPayload(config, msg));
        const message = json.message || json.body?.message || `The form service answered ${res.status}.`;
        return { ok: res.ok && json.success === true, message };
      } catch (e) {
        return { ok: false, message: e?.name === 'AbortError' ? 'The form service took too long to answer.' : 'The form service could not be reached.' };
      }
    },
  },
  mock: {
    async send(config, msg, { onMock }) {
      // The payload Web3Forms would get, without any key, for tests to inspect.
      onMock?.(web3formsPayload({ accessKey: '(mock)' }, msg));
      await new Promise((r) => setTimeout(r, config.delay ?? 500));
      return config.result === 'fail'
        ? { ok: false, message: 'Test mode: pretending the form service refused it.' }
        : { ok: true, message: 'Test mode: nothing was sent.' };
    },
  },
};

// null for an unknown provider: the page then keeps its email links.
export function createSender(config, { fetch: fetchFn = globalThis.fetch?.bind(globalThis), onMock } = {}) {
  const provider = config && PROVIDERS[config.provider];
  if (!provider) return null;
  return {
    async send(msg) {
      // The hidden honeypot was filled in: a robot. Say "sent" and send nothing.
      if (msg.botcheck) return { ok: true, message: 'Sent.' };
      return provider.send(config, msg, { fetch: fetchFn, onMock });
    },
  };
}

// The form to use here, or null for the email links.
//   env: { protocol, online, search } from the page.
// A form needs settings, a page on http(s) (never the single file on file://),
// and a connection. ?formtest=1 (or =fail) uses the mock provider: nothing is sent.
export function formMode(model, { protocol = '', online = true, search = '' } = {}) {
  if (!/^https?:$/.test(protocol) || online === false) return null;
  const test = /[?&]formtest=([^&#]*)/.exec(search);
  if (test && test[1] !== '0') return { provider: 'mock', result: test[1] === 'fail' ? 'fail' : 'ok' };
  const f = model.meta?.form;
  return f && PROVIDERS[f.provider] ? f : null;
}
