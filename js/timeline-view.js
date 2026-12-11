// The timeline page (#/timeline): "Your story" (the viewer's line as chapters),
// "Whole family" (the main story for everyone) and "Everything". The entries
// and the rules for choosing them are in timeline.js.

import { displayName, formatDate, isLiving, lifeYears, nameParts, parseDate, smartQuotes, yearOf } from './model.js';
import { esc, estInline, html, joinNames, plural, raw, ratingFor, ratingLegend, avatar, sideFilter } from './ui.js';
import { groupByDecade, lineIds, selectAll, selectFamily, storyChapters } from './timeline.js';
import { birthEstimate, estReason } from './estimates.js';
import { markerEntries, meanwhile, worldYearsByChapter } from './world.js';
import { meanwhileLine, worldMarker, worldToggle } from './world-view.js';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// The date at the top right of an entry: the year strong, the day and month small
// beneath it. The family's own qualifiers stay as written ("c.", "bef.", "aft.").
// Screen readers hear the full date.
export function dateBlock(s) {
  const d = parseDate(s);
  if (!d) return '';
  const q = { about: 'c.', before: 'bef.', after: 'aft.' }[d.qualifier] || '';
  const md = d.month ? `${d.day ? `${d.day} ` : ''}${MON[d.month - 1]}` : '';
  return html`<span class="visually-hidden">${formatDate(s)}</span><span class="tl-date" aria-hidden="true"><span class="tl-y">${q ? html`<span class="tl-q">${q}</span>` : ''}${d.year}</span>${md ? html`<span class="tl-md">${md}</span>` : ''}</span>`;
}

// Which entries carry the "in the world" marker, and the years they cover.
function worldMarks(app, list) {
  if (!app.world?.events.length) return { marked: new Set(), years: new Set() };
  const marked = markerEntries(list, app.world.byYear);
  return { marked, years: new Set(list.filter((e) => marked.has(e.id)).map((e) => e.year)) };
}

const NUMBER_WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve',
  'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];
const numberWord = (n) => NUMBER_WORDS[n] || String(n);
const lowerFirst = (s) => (s ? s[0].toLowerCase() + s.slice(1) : s);

export const MODE_LABELS = { story: 'Your story', family: 'Whole family', all: 'Everything' };

// People who share their full name with someone else in the tree (five Laurence Sullivans):
// where full names are shown they carry a birth year, and their own birth names the parents.
const namesakeCache = new WeakMap();
function namesakes(model) {
  if (!namesakeCache.has(model)) {
    const by = new Map();
    for (const p of model.people.values()) {
      if (isLiving(p)) continue;
      const n = displayName(p);
      by.set(n, [...(by.get(n) || []), p.id]);
    }
    namesakeCache.set(model, new Set([...by.values()].filter((ids) => ids.length > 1).flat()));
  }
  return namesakeCache.get(model);
}
function namesakeTag(model, e, id) {
  if (!namesakes(model).has(id)) return '';
  const p = model.get(id);
  if (e.kind === 'birth' && e.people[0] === id) {
    const parents = (model.parentUnion.get(id)?.partners || []).map((x) => model.get(x)).filter(Boolean);
    return parents.length ? `, ${esc(model.sexWord(id, 'son', 'daughter', 'child'))} of ${esc(joinNames(parents.map((x) => nameParts(x).given)))},` : '';
  }
  const y = yearOf(p.born);
  return y ? ` <span class="tl-yr">(b. ${y})</span>` : '';
}

// The sentence of an entry, as HTML: people as links (the card opens in place),
// the place as a link to the map.
export function entrySentence(app, e, { short = false, prefix = null } = {}) {
  let out = '';
  for (const part of e.parts) {
    if (typeof part === 'string') out += esc(smartQuotes(part));
    else if (part.person) {
      const p = app.model.get(part.person);
      const name = !p ? 'someone' : short ? nameParts(p).given : displayName(p);
      // A child named after a parent in the same chapter: "their son Laurence", so the two are not confused.
      const pre = prefix?.(part.person) || '';
      if (pre) out += `${esc(out ? pre : pre[0].toUpperCase() + pre.slice(1))} `;
      out += `<a class="tl-person" href="#/person/${esc(part.person)}">${esc(name)}</a>`;
      if (p && !short) out += namesakeTag(app.model, e, part.person);
    } else if (part.place) {
      const text = smartQuotes(e.placeText || '');
      out += e.place ? `<a class="tl-place" href="#/map/${esc(e.place.id)}" aria-label="${esc(text)}, on the map"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-6.5-6.2-6.5-11a6.5 6.5 0 0 1 13 0c0 4.8-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/></svg>${esc(text)}</a>` : esc(text);
    }
  }
  if (!/[.!?]$/.test(out.replace(/<[^>]+>/g, '').trim())) out += '.';
  return out;
}

function relLine(app, e, show) {
  const ids = e.people.filter(show);
  if (!ids.length) return '';
  const words = ids.map((id) => (id === app.viewerId ? 'You' : app.rel(id).text)).filter(Boolean);
  if (!words.length) return '';
  return html`<span class="tl-rel">${coupleLabel(words)}</span>`;
}

function entryItem(app, e, { short = false, showRel = () => false, marked = null, prefix = null } = {}) {
  const cls = ['tl-item', `kind-${e.kind}`];
  if (e.context) cls.push('is-context');
  if (e.candidate) cls.push('is-candidate');
  if (e.rating) cls.push(`r-${e.rating}`);
  if (e.people.includes(app.viewerId)) cls.push('is-you');
  else if (e.people.some(showRel)) cls.push('is-line');
  const marker = marked?.has(e.id) ? worldMarker(app, e.year) : '';
  const when = html`<div class="tl-when">${e.date ? dateBlock(e.date) : ''}${marker}</div>`;
  if (e.context) {
    return html`<li class="${cls.join(' ')}" id="tl-${e.id}">
      ${when}
      <div class="tl-body"><p class="tl-what"><span class="tl-tag">In Ireland</span> ${raw(entrySentence(app, e))}${e.place ? html` <a class="tl-place tl-place-quiet" href="#/map/${e.place.id}">${smartQuotes(e.place.name)}</a>` : ''}</p>
      ${e.detail ? html`<p class="tl-detail">${smartQuotes(e.detail)}</p>` : ''}</div>
    </li>`;
  }
  const familyEvent = e.origin === 'event';
  return html`<li class="${cls.join(' ')}" id="tl-${e.id}">
    ${when}
    <div class="tl-body">
      <p class="tl-what">${raw(entrySentence(app, e, { short, prefix }))}</p>
      ${e.detail ? html`<p class="tl-detail">${smartQuotes(e.detail)}</p>` : ''}
      ${familyEvent && e.people.length ? html`<p class="tl-detail">With ${raw(e.people.map((id) => `<a class="tl-person" href="#/person/${esc(id)}">${esc(displayName(app.model.get(id)))}</a>`).join(', '))}</p>` : ''}
      ${familyEvent && e.place ? html`<p class="tl-detail"><a class="tl-place" href="#/map/${e.place.id}">${smartQuotes(e.place.name)}</a></p>` : ''}
      ${e.note ? html`<p class="tl-note">${smartQuotes(e.note)}</p>` : ''}
      <p class="tl-meta">${e.rating ? ratingFor(app, e.rating, e.sources) : ''}${relLine(app, e, showRel)}</p>
    </div>
  </li>`;
}

function decadeList(app, list, opts) {
  const groups = groupByDecade(list);
  const { marked, years: markedYears } = worldMarks(app, list);
  // Years with world events but no family entry: one "Meanwhile" line per decade shown, which
  // also gathers the years of any decades after it that have no family entries at all.
  const worldYears = (d) => {
    const i = groups.findIndex((g) => g.decade === d);
    const from = i === 0 ? -Infinity : d;
    const to = i + 1 < groups.length ? groups[i + 1].decade : Infinity;
    return (app.world?.years || []).filter((y) => y >= from && y < to);
  };
  return html`${groups.length > 2 ? html`<div class="tl-jump" role="group" aria-label="Jump to a decade">${groups.map((g) => html`<button type="button" data-jump="tl-d-${g.decade}">${g.label}</button>`)}</div>` : ''}
    ${groups.map((g) => html`<section class="tl-decade" aria-labelledby="tl-d-${g.decade}">
      <h2 class="tl-decade-h" id="tl-d-${g.decade}" tabindex="-1">${g.label}</h2>
      <ol class="tl-list">${g.entries.map((e) => entryItem(app, e, { ...opts, marked }))}</ol>
      ${meanwhileLine(meanwhile(worldYears(g.decade), app.world?.byYear || new Map(), markedYears))}
    </section>`)}`;
}

function livingSection(app, living) {
  if (!living.length) return '';
  const sorted = [...living].sort((a, b) => a.sort - b.sort);
  return html`<section class="tl-living" aria-labelledby="h-tl-living">
    <h2 id="h-tl-living">The living family</h2>
    <p class="sub">${plural(sorted.length, 'birth')}. Living people are shown by first name and birth year only.</p>
    <ul class="tl-living-list">${sorted.map((e) => {
      const id = e.people[0];
      return html`<li${id === app.viewerId ? raw(' class="is-you"') : ''}><span class="tl-living-year">${e.year}</span> <a class="tl-person" href="#/person/${id}">${displayName(app.model.get(id))}</a>${id === app.viewerId ? html` <span class="tl-rel">You</span>` : ''}</li>`;
    })}</ul>
  </section>`;
}

// "Your great-grandfather" + "Your great-grandmother" -> "Your great-grandparents".
export function coupleLabel(texts) {
  const t = texts.filter(Boolean);
  if (!t.length) return '';
  if (t.length === 1) return t[0];
  const neutral = t.map((x) => x.replace(/\b(father|mother)\b/g, 'parent').replace(/(grand)(father|mother)\b/g, '$1parent'));
  if (neutral.every((x) => x === neutral[0]) && /parent(-in-law)?$/.test(neutral[0])) {
    return neutral[0].replace(/parent-in-law$/, 'parents-in-law').replace(/parent$/, 'parents');
  }
  return `${t.slice(0, -1).join(', ')} and ${lowerFirst(t[t.length - 1])}`;
}

function chapterHead(app, ch) {
  const { model } = app;
  const viewer = app.viewerId;
  const people = ch.partners.map((id) => model.get(id));
  const label = ch.isViewer
    ? (ch.partners.length > 1 ? `You and ${joinNames(ch.partners.slice(1).map((id) => lowerFirst(app.rel(id).text)))}` : 'You')
    : coupleLabel(ch.partners.map((id) => (id === viewer ? 'You' : app.rel(id).text)));
  const title = joinNames(people.map((p) => displayName(p)));
  const years = (p) => {
    const y = lifeYears(p);
    if (y) return y;
    const est = birthEstimate(model, p.id);
    return est ? estInline(app, p.id, est) : 'Dates not known';
  };
  return html`<header class="tl-ch-head">
    <p class="tl-ch-rel">${label}</p>
    <h2 class="tl-ch-title" id="ch-${ch.id}" tabindex="-1">${title}</h2>
    ${chapterWhen(app, ch)}
    <ul class="tl-ch-people">${people.map((p) => html`<li><a class="tl-ch-person" href="#/person/${p.id}">${avatar(app, p, 40)}<span><span class="tl-ch-name">${nameParts(p).given}</span><span class="tl-ch-years">${years(p)}</span></span></a></li>`)}</ul>
  </header>`;
}

// Top right of a chapter: the years its own entries cover ("1863–1893"), or, with none,
// the couple's estimated birth year ("~1820"), marked as an estimate.
function chapterWhen(app, ch) {
  const own = ch.entries.filter((e) => !e.context && e.year != null).map((e) => e.year);
  if (own.length) {
    const a = Math.min(...own); const b = Math.max(...own);
    // A chapter with anyone living is not over: a closed span would read as a lifespan.
    if (ch.partners.some((id) => isLiving(app.model.get(id)))) {
      return html`<p class="tl-ch-when"><span class="tl-ch-from">from </span>${a}</p>`;
    }
    return html`<p class="tl-ch-when"><span class="visually-hidden">Years: </span>${a === b ? a : html`${a}<span aria-hidden="true">–</span><span class="visually-hidden"> to </span>${b}`}</p>`;
  }
  if (ch.estimated && ch.bornFrom != null) {
    return html`<p class="tl-ch-when is-est" title="An estimate: no record gives it"><span aria-hidden="true">~</span><span class="visually-hidden">Born about </span>${ch.bornFrom}<span class="visually-hidden">, an estimate</span></p>`;
  }
  return '';
}

// Partners whose birth year is only an estimate, explained in words. With no dated
// entries this takes the place of "No dates recorded yet"; otherwise it is a quiet note.
function chapterEstimates(app, ch, { empty }) {
  const { model } = app;
  const given = (id) => nameParts(model.get(id)).given;
  const ests = ch.partners.map((id) => ({ id, est: lifeYears(model.get(id)) ? null : birthEstimate(model, id) })).filter((x) => x.est);
  if (!ests.length) return empty ? html`<p class="tl-empty">No dates recorded yet for ${joinNames(ch.partners.map(given))}.</p>` : '';
  const shared = ests.length > 1 && ests.every((x) => x.est.year === ests[0].est.year && x.est.basis === ests[0].est.basis && x.est.fromId === ests[0].est.fromId);
  let text;
  if (shared) {
    text = `${ests.length === 2 ? 'Both' : 'All'} were probably born around ${ests[0].est.year}, an estimate ${estReason(model, ests[0].id, ests[0].est, { pron: 'their' })}.`;
  } else {
    text = ests.map(({ id, est }) => `${empty && ests.length === 1 && ch.partners.length === 1 ? model.sexWord(id, 'He', 'She', 'They') : given(id)} was probably born around ${est.year}, an estimate ${estReason(model, id, est)}.`).join(' ');
  }
  const lead = empty ? `No record gives ${joinNames(ch.partners.map(given))}’s dates yet. ` : '';
  const known = empty ? ch.partners.filter((id) => !ests.some((x) => x.id === id)) : [];
  return html`<p class="${empty ? 'tl-empty tl-est' : 'tl-est tl-est-note'}"><span class="tl-est-mark" aria-hidden="true">~</span>${lead}${text}${known.length ? ` No dates recorded yet for ${joinNames(known.map(given))}.` : ''}</p>`;
}

function chapterNext(app, ch) {
  if (!ch.child || !app.model.get(ch.child)) return '';
  const n = ch.childCount;
  const you = ch.child === app.viewerId;
  const name = nameParts(app.model.get(ch.child)).given;
  const phrase = n <= 1 ? (you ? 'their only child' : 'their only child') : `one of ${numberWord(n)} children`;
  return html`<p class="tl-ch-next">${you ? html`<a class="tl-person" href="#/person/${ch.child}">You</a> were ${phrase}.` : html`<a class="tl-person" href="#/person/${ch.child}">${name}</a> was ${phrase}.`}</p>`;
}

function storyBody(app, story) {
  const { model } = app;
  // The wider world: a marker on the first entry of each year down the page, and per
  // chapter one "Meanwhile" line for its years that no entry marks.
  const { marked, years: markedYears } = worldMarks(app, story.chapters.flatMap((c) => c.entries));
  const worldByChapter = worldYearsByChapter(story.chapters.map((c) => ({ id: c.id, period: c.worldPeriod })), app.world?.years || []);
  return html`<div class="tl-chapters">${story.chapters.map((ch) => {
    const members = new Set(ch.partners);
    const parentNames = new Set(ch.partners.map((id) => nameParts(model.get(id)).given));
    const namesakes = new Set((ch.children || ch.union?.children || []).filter((id) => !members.has(id) && model.get(id) && parentNames.has(nameParts(model.get(id)).given)));
    const prefix = (id) => (namesakes.has(id) ? `their ${model.sexWord(id, 'son', 'daughter', 'child')}` : '');
    return html`<section class="tl-chapter${ch.isViewer ? ' is-you' : ''}" aria-labelledby="ch-${ch.id}">
      ${chapterHead(app, ch)}
      ${ch.entries.length
        ? html`<ol class="tl-list">${ch.entries.map((e) => entryItem(app, e, { short: true, marked, prefix, showRel: (id) => !members.has(id) && model.get(id) && (ch.isViewer ? (ch.children || []).includes(id) : false) }))}</ol>
          ${chapterEstimates(app, ch, { empty: false })}`
        : chapterEstimates(app, ch, { empty: true })}
      ${meanwhileLine(meanwhile(worldByChapter.get(ch.id) || [], app.world?.byYear || new Map(), markedYears))}
      ${chapterNext(app, ch)}
    </section>`;
  })}</div>`;
}

export function renderTimeline(app, mode) {
  const { model } = app;
  const entries = app.timeline || [];
  const viewer = model.get(app.viewerId);
  const vName = nameParts(viewer).given;
  let body;
  let lede;
  let count = 0;
  let effective = mode;
  let note = '';
  if (mode === 'story') {
    const story = storyChapters(model, entries, app.viewerId);
    if (story.via === 'none') {
      effective = 'family';
      note = html`<p class="tl-fallback">${vName}’s own parents are not in the tree yet, so there is no line to follow back. Here is the whole family’s story instead.</p>`;
    } else {
      const first = story.chapters[0];
      const top = first && !first.isViewer ? joinNames(first.partners.map((id) => displayName(model.get(id)))) : '';
      const spouse = story.spouseId ? nameParts(model.get(story.spouseId)).given : '';
      lede = story.via === 'spouse'
        ? `You married into the family, so this follows ${spouse}’s line${top ? `, from ${top}` : ''} down to the two of you. Each couple is a chapter, with the main events of their lives.`
        : `Your line${top ? `, from ${top}` : ''} down to you. Each couple is a chapter, with the main events of their lives.`;
      count = story.chapters.reduce((s, c) => s + c.entries.length, 0);
      body = storyBody(app, story);
    }
  }
  if (effective !== 'story') {
    const ids = lineIds(model, app.viewerId);
    const show = (id) => ids.has(id) && model.get(id);
    const mine = app.entries || entries;
    const { main, living } = effective === 'all' ? selectAll(mine) : selectFamily(mine, model, app.viewerId);
    count = main.length;
    lede = effective === 'all'
      ? 'Every dated fact in the tree, for everyone, oldest first. Candidate records say “may have” and are marked “Not yet certain”.'
      : 'The family’s story in date order: the main events for everyone, with every birth, marriage and death in your own line marked with how they are related to you.';
    body = html`${decadeList(app, main, { showRel: show })}${livingSection(app, living)}`;
  }
  return html`<div class="page page-narrow tl-page" data-person-sheet>
    <p class="eyebrow">Timeline</p>
    <h1 tabindex="-1">${effective === 'story' ? (mode === 'story' ? 'Your story' : MODE_LABELS[effective]) : effective === 'all' ? 'Everything, in date order' : 'The family’s story'}</h1>
    <nav class="seg tl-seg" aria-label="How much of the story">${['story', 'family', 'all'].map((m) => html`<a href="#/timeline/${m}" aria-current="${m === mode ? 'true' : 'false'}">${MODE_LABELS[m]}</a>`)}</nav>
    ${note}
    ${effective !== 'story' ? sideFilter(app) : ''}
    ${lede ? html`<p class="lede tl-lede">${lede}</p>` : ''}
    <p class="tl-count">${plural(count, 'entry', 'entries')}. Tap a name to see the person; tap a place to see it on the map.</p>
    ${app.world?.events.length ? html`<p class="tl-world-key">${worldToggle(app)}</p>` : ''}
    ${body}
    <details class="rating-help"><summary>What do these labels mean?</summary>
      ${ratingLegend(model.meta, { sources: true })}</details>
  </div>`;
}

// Decade buttons scroll to their heading.
export function wireTimeline(root) {
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-jump]');
    if (!b) return;
    const h = document.getElementById(b.dataset.jump);
    if (!h) return;
    const smooth = !(typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
    h.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' });
    h.focus({ preventScroll: true });
  });
}
