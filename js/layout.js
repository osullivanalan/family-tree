// Tree layout. Pure: takes the model and returns boxes and lines in tree
// coordinates; the view draws them. Two modes:
//
//   focus: one person with their ancestors above, their brothers and sisters
//          (with partners) beside them, and their descendants below.
//   all:   every person, descending from the earliest ancestors.
//
// Generations sit in rows. A family unit is one person with their partners
// beside them; children hang from the line between the couple. Sibling
// units are packed with per-row contours (and contours for the gaps between
// rows, where the connecting lines run), so no two boxes overlap and no two
// families' lines cross. Someone who appears twice (cousins who married,
// say) is drawn in full once and as a dashed "see also" box elsewhere.

import { ancestorLines } from './model.js';

export const SIZE = {
  W: 220, // card width
  H: 112, // card height
  PG: 44, // gap between partners
  SG: 32, // gap between brothers and sisters
  FG: 72, // gap between families on deeper rows
  BG: 56, // gap between connecting lines of different families
  ROWGAP: 104, // vertical space between generations
};

const rowY = (row) => row * (SIZE.H + SIZE.ROWGAP);
const midY = (row) => rowY(row) + SIZE.H / 2;
const bottomY = (row) => rowY(row) + SIZE.H;
const barY = (row, k = 0, n = 1) => bottomY(row) + SIZE.ROWGAP / 2 + (k - (n - 1) / 2) * 10;
const rowKey = (row) => row * 2;
const gapKey = (row) => row * 2 + 1; // the band below `row`

function newBlock() {
  return { boxes: [], segs: [], toggles: [], badges: [], contour: new Map() };
}

function extend(contour, key, l, r) {
  const c = contour.get(key);
  if (!c) contour.set(key, [l, r]);
  else { c[0] = Math.min(c[0], l); c[1] = Math.max(c[1], r); }
}

function shiftBlock(b, dx) {
  if (!dx) return;
  for (const x of b.boxes) x.x += dx;
  for (const s of b.segs) { s.x1 += dx; s.x2 += dx; }
  for (const t of b.toggles) t.x += dx;
  for (const t of b.badges) t.x += dx;
  for (const c of b.contour.values()) { c[0] += dx; c[1] += dx; }
  if (b.anchor != null) b.anchor += dx;
}

function mergeInto(target, src) {
  target.boxes.push(...src.boxes);
  target.segs.push(...src.segs);
  target.toggles.push(...src.toggles);
  target.badges.push(...src.badges);
  for (const [k, [l, r]] of src.contour) extend(target.contour, k, l, r);
}

// How far `right` must move so it clears `left` on every shared row and band.
function separation(left, right, topRow, gapTop) {
  let shift = -Infinity;
  for (const [k, [l]] of right.contour) {
    const lc = left.get ? left.get(k) : left.contour.get(k);
    if (!lc) continue;
    const isGap = k % 2 !== 0;
    const gap = isGap ? SIZE.BG : k === rowKey(topRow) ? gapTop : SIZE.FG;
    shift = Math.max(shift, lc[1] + gap - l);
  }
  return shift === -Infinity ? 0 : shift;
}

// Place blocks left to right as tightly as their contours allow.
function packBlocks(blocks, topRow, gapTop = SIZE.SG) {
  const out = newBlock();
  blocks.forEach((b, i) => {
    if (i > 0) shiftBlock(b, separation(out.contour, b, topRow, gapTop));
    mergeInto(out, b);
  });
  return out;
}

function box(id, x, row, extra = {}) {
  return { id, x, row, ...extra };
}

// In the whole tree every person belongs to one family block (see layoutAll).
// Inside any other block they are only ever a cross-reference card, so a
// folded branch can never resurface in full inside an in-law's family.
function foreign(ctx, id) {
  return !!ctx.owner && ctx.owner.has(id) && ctx.owner.get(id) !== ctx.root;
}

// One family unit: person `pid` with partners, and (unless collapsed) the
// children of each union below, laid out recursively.
function layoutUnit(pid, row, ctx) {
  const { model } = ctx;
  const { W, PG } = SIZE;
  const block = newBlock();
  const isRef = ctx.placed.has(pid) || foreign(ctx, pid);
  if (!foreign(ctx, pid)) ctx.placed.add(pid);
  block.anchorBox = box(pid, 0, row, { ref: isRef });
  block.boxes.push(block.anchorBox);
  extend(block.contour, rowKey(row), -W / 2, W / 2);
  if (isRef) return block;

  const unions = model.unionsFor(pid).filter((u) => !ctx.unionsDone.has(u.id));
  for (const u of unions) ctx.unionsDone.add(u.id);
  if (!unions.length) return block;

  const collapsed = ctx.isCollapsed(pid);
  const partnerOf = (u) => u.partners.find((p) => p !== pid && model.people.has(p)) || null;

  // Partner positions: one union -> [P][S]; several -> [S1][P][S2][S3]...
  const slots = unions.map((u) => ({ u, partner: partnerOf(u), x: null, adjacent: true }));
  if (slots.length === 1) {
    if (slots[0].partner) slots[0].x = W + PG;
  } else {
    let left = true;
    let rightX = 0;
    for (const s of slots) {
      if (!s.partner) continue;
      if (left) { s.x = -(W + PG); left = false; } else { rightX += W + PG; s.x = rightX; }
    }
  }
  // A partner further right than the next box is joined by a lower line.
  let lastRight = 0;
  for (const s of slots) {
    if (s.x == null) continue;
    if (s.x > 0) { s.adjacent = s.x - lastRight === W + PG; lastRight = s.x; }
  }

  // Children of each union.
  const groups = [];
  for (const s of slots) {
    const kids = (s.u.children || []).filter((c) => model.people.has(c));
    if (!kids.length) continue;
    if (collapsed) { groups.push({ slot: s, kids, block: null }); continue; }
    const blocks = kids.map((c) => layoutUnit(c, row + 1, ctx));
    const g = packBlocks(blocks, row + 1);
    groups.push({ slot: s, kids, block: g, kidX: () => blocks.map((b) => b.anchorBox.x) });
  }

  const dropFor = (s) => {
    if (s.x == null) return 0;
    if (s.adjacent) return s.x / 2;
    return s.x - (W + PG) / 2;
  };

  // Line the children up under their parents. With several unions, the
  // first group sits under its drop line and later partners move right.
  const expanded = groups.filter((g) => g.block);
  if (expanded.length) {
    const all = packBlocks(expanded.map((g) => g.block), row + 1, SIZE.FG);
    const centre = (g) => { const k = g.kidX(); return (k[0] + k[k.length - 1]) / 2; };
    if (expanded.length === 1) {
      shiftBlock(all, dropFor(expanded[0].slot) - centre(expanded[0]));
    } else {
      shiftBlock(all, dropFor(expanded[0].slot) - centre(expanded[0]));
      let prev = expanded[0].slot.x ?? 0;
      for (const g of expanded.slice(1)) {
        const s = g.slot;
        if (s.x == null || s.x <= 0) continue;
        const want = s.adjacent ? 2 * centre(g) : centre(g) + (W + PG) / 2;
        const min = Math.max(prev, 0) + W + PG;
        const nx = Math.max(min, want);
        const delta = nx - s.x;
        if (delta > 0) for (const t of slots) if (t.x != null && t.x >= s.x) t.x += delta;
        prev = s.x;
      }
    }
    mergeInto(block, all);
  }

  // Partner boxes, marriage lines, drops, bars and stems.
  const top = rowY(row);
  let minX = 0;
  let maxX = 0;
  slots.forEach((s, i) => {
    if (s.x == null) return;
    const pIsRef = ctx.placed.has(s.partner) || foreign(ctx, s.partner);
    if (!foreign(ctx, s.partner)) ctx.placed.add(s.partner);
    block.boxes.push(box(s.partner, s.x, row, { ref: pIsRef, partnerOf: pid }));
    minX = Math.min(minX, s.x);
    maxX = Math.max(maxX, s.x);
    const a = Math.min(0, s.x);
    const b = Math.max(0, s.x);
    if (s.adjacent) {
      block.segs.push({ kind: 'marriage', union: s.u.id, x1: a + W / 2, y1: midY(row), x2: b - W / 2, y2: midY(row) });
    } else {
      // Below the row of cards: down from P, across, up to the partner.
      const y = bottomY(row) + 10 + i * 8;
      block.segs.push({ kind: 'marriage', union: s.u.id, x1: W / 4, y1: bottomY(row), x2: W / 4, y2: y });
      block.segs.push({ kind: 'marriage', union: s.u.id, x1: W / 4, y1: y, x2: s.x - W / 4, y2: y });
      block.segs.push({ kind: 'marriage', union: s.u.id, x1: s.x - W / 4, y1: y, x2: s.x - W / 4, y2: bottomY(row) });
    }
  });
  extend(block.contour, rowKey(row), minX - W / 2, maxX + W / 2);

  const n = expanded.length;
  let k = 0;
  for (const g of groups) {
    const s = g.slot;
    const dx = dropFor(s);
    const dropTop = s.x == null ? bottomY(row) : s.adjacent ? midY(row) : bottomY(row) + 10 + slots.indexOf(s) * 8;
    if (!g.block) {
      // Collapsed: a short line to a "7 children" button.
      const y = bottomY(row) + 30;
      block.segs.push({ kind: 'drop', union: s.u.id, x1: dx, y1: dropTop, x2: dx, y2: y - 14 });
      block.toggles.push({ pid, union: s.u.id, x: dx, y, collapsed: true, count: g.kids.length });
      extend(block.contour, gapKey(row), dx - 80, dx + 80);
      continue;
    }
    const by = barY(row, k++, n);
    const kids = g.kidX();
    block.segs.push({ kind: 'drop', union: s.u.id, x1: dx, y1: dropTop, x2: dx, y2: by });
    const l = Math.min(dx, kids[0]);
    const r = Math.max(dx, kids[kids.length - 1]);
    if (r > l) block.segs.push({ kind: 'bar', union: s.u.id, x1: l, y1: by, x2: r, y2: by });
    for (const kx of kids) block.segs.push({ kind: 'stem', union: s.u.id, x1: kx, y1: by, x2: kx, y2: rowY(row + 1) });
    extend(block.contour, gapKey(row), l - 4, r + 4);
    if (ctx.collapsible) {
      block.toggles.push({ pid, union: s.u.id, x: dx, y: bottomY(row) + 20, collapsed: false, count: g.kids.length });
      extend(block.contour, gapKey(row), dx - 20, dx + 20);
    }
  }
  return block;
}

// Ancestors above `pid` (who stands at x = 0 on `row`). Returns a block
// holding the ancestors only.
function layoutPedigree(pid, row, ctx, depthLeft = 30) {
  const { model } = ctx;
  const { W, PG } = SIZE;
  const block = newBlock();
  block.anchor = 0;
  const u = model.parentUnion.get(pid);
  if (!u || depthLeft <= 0) return block;
  const parents = u.partners.filter((p) => model.people.has(p));
  if (!parents.length) return block;
  ctx.unionsDone.add(u.id);
  const pr = row - 1;

  const peds = parents.map((p) => {
    const already = ctx.placed.has(p);
    ctx.placed.add(p);
    const b = already ? newBlock() : layoutPedigree(p, pr, ctx, depthLeft - 1);
    b.anchor = 0;
    b.boxes.push(box(p, 0, pr, { ref: already }));
    extend(b.contour, rowKey(pr), -W / 2, W / 2);
    return b;
  });

  let mid = 0;
  if (peds.length === 1) {
    mergeInto(block, peds[0]);
    block.segs.push({ kind: 'drop', union: u.id, x1: 0, y1: bottomY(pr), x2: 0, y2: rowY(row) });
  } else {
    const [A, B] = peds;
    const d = Math.max(W + PG, separation(A.contour, B, pr, PG));
    shiftBlock(B, d);
    mergeInto(block, A);
    mergeInto(block, B);
    block.segs.push({ kind: 'marriage', union: u.id, x1: W / 2, y1: midY(pr), x2: d - W / 2, y2: midY(pr) });
    mid = d / 2;
    shiftBlock(block, -mid);
    block.segs.push({ kind: 'drop', union: u.id, x1: 0, y1: midY(pr), x2: 0, y2: rowY(row) });
  }
  extend(block.contour, gapKey(pr), -4, 4);
  const others = (u.children || []).filter((c) => c !== pid && model.people.has(c)).length;
  if (others > 0) {
    block.badges.push({ x: 14, y: bottomY(pr) + SIZE.ROWGAP / 2, count: others, target: pid, union: u.id });
    extend(block.contour, gapKey(pr), -4, 14 + 200);
  }
  return block;
}

function finish(block, extra) {
  const { W, H } = SIZE;
  const nodes = block.boxes.map((b) => ({
    id: b.id, ref: !!b.ref, partnerOf: b.partnerOf || null,
    x: b.x - W / 2, y: rowY(b.row), w: W, h: H, cx: b.x, row: b.row,
  }));
  let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
  for (const n of nodes) {
    minX = Math.min(minX, n.x); minY = Math.min(minY, n.y);
    maxX = Math.max(maxX, n.x + n.w); maxY = Math.max(maxY, n.y + n.h);
  }
  for (const s of block.segs) {
    minX = Math.min(minX, s.x1, s.x2); maxX = Math.max(maxX, s.x1, s.x2);
    maxY = Math.max(maxY, s.y1, s.y2);
  }
  for (const t of block.toggles) { minX = Math.min(minX, t.x - 80); maxX = Math.max(maxX, t.x + 80); maxY = Math.max(maxY, t.y + 20); }
  for (const t of block.badges) { maxX = Math.max(maxX, t.x + 200); }
  if (!nodes.length) { minX = minY = 0; maxX = maxY = 1; }
  return {
    nodes, segs: block.segs, toggles: block.toggles, badges: block.badges,
    bounds: { x: minX, y: minY, w: maxX - minX, h: maxY - minY },
    ...extra,
  };
}

function newCtx(model, opts, isCollapsed) {
  return {
    model,
    placed: new Set(),
    unionsDone: new Set(),
    isCollapsed,
    collapsible: opts.collapsible !== false,
  };
}

// Focus: ancestors, brothers and sisters, partners, descendants.
// opts.toggled: Map(personId -> collapsed boolean) set by the reader.
export function layoutFocus(model, focusId, opts = {}) {
  const toggled = opts.toggled || new Map();
  const descendants = new Set([focusId]);
  const stack = [focusId];
  while (stack.length) {
    for (const c of model.childrenOf(stack.pop())) if (!descendants.has(c)) { descendants.add(c); stack.push(c); }
  }
  const isCollapsed = (pid) => (toggled.has(pid) ? toggled.get(pid) : !descendants.has(pid));
  const ctx = newCtx(model, opts, isCollapsed);
  const { W, PG } = SIZE;
  const pu = model.parentUnion.get(focusId);
  if (!pu) {
    const b = layoutUnit(focusId, 0, ctx);
    return finish(b, { mode: 'focus', focusId });
  }
  ctx.unionsDone.add(pu.id);
  const parents = pu.partners.filter((p) => model.people.has(p));
  parents.forEach((p) => ctx.placed.add(p));

  const sibBlocks = pu.children.filter((c) => model.people.has(c)).map((c) => layoutUnit(c, 0, ctx));
  const sibs = packBlocks(sibBlocks, 0);
  const anchors = sibBlocks.map((b) => b.anchorBox.x);
  const kidsCentre = (anchors[0] + anchors[anchors.length - 1]) / 2;

  // Parents and everyone above them.
  const peds = parents.map((p) => {
    const b = layoutPedigree(p, -1, ctx);
    b.anchor = 0;
    b.boxes.push(box(p, 0, -1, {}));
    extend(b.contour, rowKey(-1), -W / 2, W / 2);
    return b;
  });
  const top = newBlock();
  let drop = 0;
  if (peds.length === 1) {
    mergeInto(top, peds[0]);
  } else if (peds.length === 2) {
    const [A, B] = peds;
    const d = Math.max(W + PG, separation(A.contour, B, -1, PG));
    shiftBlock(B, d);
    mergeInto(top, A);
    mergeInto(top, B);
    top.segs.push({ kind: 'marriage', union: pu.id, x1: W / 2, y1: midY(-1), x2: d - W / 2, y2: midY(-1) });
    drop = d / 2;
  }
  shiftBlock(top, kidsCentre - drop);
  drop = kidsCentre;
  const by = barY(-1);
  const dropTop = peds.length === 2 ? midY(-1) : bottomY(-1);
  top.segs.push({ kind: 'drop', union: pu.id, x1: drop, y1: dropTop, x2: drop, y2: by });
  const l = Math.min(drop, anchors[0]);
  const r = Math.max(drop, anchors[anchors.length - 1]);
  if (r > l) top.segs.push({ kind: 'bar', union: pu.id, x1: l, y1: by, x2: r, y2: by });
  for (const a of anchors) top.segs.push({ kind: 'stem', union: pu.id, x1: a, y1: by, x2: a, y2: rowY(0) });
  mergeInto(top, sibs);
  partnerParentLinks(model, top);
  return finish(top, { mode: 'focus', focusId });
}

// A partner whose own parents are known but not drawn gets a small link just
// above their card ("Her father ›") to the tree around them, where the
// parents are shown. Their parents cannot be drawn above them here: the
// partner usually stands between brothers and sisters of the person they
// married, so a line down to them would cross that family's line.
function partnerParentLinks(model, block) {
  const drawn = new Set(block.boxes.map((b) => b.id));
  for (const b of block.boxes) {
    if (b.ref || !b.partnerOf) continue;
    const u = model.parentUnion.get(b.id);
    const parents = u ? u.partners.filter((p) => model.people.has(p)) : [];
    if (!parents.length || parents.some((p) => drawn.has(p))) continue;
    const x = b.x - SIZE.W / 2 + 10;
    const y = rowY(b.row) - 24;
    // Only where it touches no line (the badge is up to W - 20 wide, 28 high).
    const r = { x1: x - 4, y1: y - 16, x2: x + SIZE.W - 20, y2: y + 16 };
    const hits = block.segs.some((s) => Math.min(s.x1, s.x2) <= r.x2 && Math.max(s.x1, s.x2) >= r.x1
      && Math.min(s.y1, s.y2) <= r.y2 && Math.max(s.y1, s.y2) >= r.y1);
    const onToggle = block.toggles.some((t) => t.x - 70 <= r.x2 && t.x + 70 >= r.x1 && t.y - 16 <= r.y2 && t.y + 16 >= r.y1);
    if (hits || onToggle) continue;
    block.badges.push({ kind: 'parents', x, y, target: b.id, parents, union: u.id });
  }
}

// Generation numbers for every person: 0 at `start`, parents -1, children +1,
// partners equal. Used to line up separate root families by generation.
function generations(model, start) {
  const gen = new Map();
  const visit = (s, g0) => {
    gen.set(s, g0);
    const q = [s];
    while (q.length) {
      const cur = q.shift();
      const g = gen.get(cur);
      const step = (id, v) => { if (!gen.has(id) && model.people.has(id)) { gen.set(id, v); q.push(id); } };
      for (const p of model.parentsOf(cur)) step(p, g - 1);
      for (const c of model.childrenOf(cur)) step(c, g + 1);
      for (const { id } of model.partnersOf(cur)) step(id, g);
    }
  };
  if (start) visit(start, 0);
  for (const id of model.people.keys()) if (!gen.has(id)) visit(id, 0);
  return gen;
}

// Everyone, from the earliest ancestors down.
//
// The tree is drawn as separate family blocks: the main one from the
// viewer's earliest ancestor, then one for each family that is only joined
// to it by marriage (an in-law's parents and brothers and sisters). A first
// pass with every branch open decides which block owns each person; that
// block alone draws them in full, every other block shows a cross-reference.
// In-law blocks then sit on whichever side of the tree brings their
// cross-reference nearest the full card they point to.
export function layoutAll(model, opts = {}) {
  const toggled = opts.toggled || new Map();
  const viewer = opts.viewerId && model.people.has(opts.viewerId) ? opts.viewerId : null;
  const primary = viewer ? ancestorLines(model, viewer)[0][0] : null;
  const gen = generations(model, primary);
  const roots = [];
  if (primary) roots.push(primary);
  for (const id of model.people.keys()) if (!model.parentUnion.has(id) && id !== primary) roots.push(id);

  // A root who married into a family with known parents is drawn beside
  // their partner, not as a tree of their own.
  const marriedIn = (id) => model.partnersOf(id).some(({ id: p }) => model.parentUnion.has(p));

  // Pass 1, nothing folded: which block owns whom.
  const dry = newCtx(model, opts, () => false);
  const starts = [];
  const owner = new Map();
  const take = (id) => {
    dry.root = id;
    const b = layoutUnit(id, gen.get(id) || 0, dry);
    starts.push(id);
    for (const x of b.boxes) if (!x.ref && !owner.has(x.id)) owner.set(x.id, id);
  };
  for (const id of roots) if (!dry.placed.has(id) && !marriedIn(id)) take(id);
  for (const id of model.people.keys()) if (!dry.placed.has(id)) take(id);

  // Pass 2, with the reader's folds.
  const ctx = newCtx(model, opts, (pid) => toggled.get(pid) === true);
  ctx.owner = owner;
  const blocks = starts.map((id) => {
    ctx.root = id;
    return layoutUnit(id, gen.get(id) || 0, ctx);
  });

  const all = newBlock();
  mergeInto(all, blocks[0]);
  const fullX = new Map();
  const note = (b) => { for (const x of b.boxes) if (!x.ref) fullX.set(x.id, x.x); };
  note(blocks[0]);

  // Where a block's cross-reference points: the full card, or, if that is
  // folded away, the nearest drawn ancestor of the person or their partner.
  const targetX = (id) => {
    const seen = new Set();
    const q = [id, ...model.partnersOf(id).map((p) => p.id)];
    while (q.length) {
      const cur = q.shift();
      if (seen.has(cur)) continue;
      seen.add(cur);
      if (fullX.has(cur)) return fullX.get(cur);
      q.push(...model.parentsOf(cur));
    }
    return null;
  };
  const link = (b) => {
    for (const x of b.boxes) {
      if (!x.ref) continue;
      const t = targetX(x.id);
      if (t != null) return { from: x, to: t };
    }
    return null;
  };
  const gap = SIZE.FG * 2;
  const rightShift = (contour, b) => {
    let s = -Infinity;
    for (const [k, [l]] of b.contour) { const c = contour.get(k); if (c) s = Math.max(s, c[1] + gap - l); }
    return s;
  };
  const leftShift = (contour, b) => {
    let s = Infinity;
    for (const [k, [, r]] of b.contour) { const c = contour.get(k); if (c) s = Math.min(s, c[0] - gap - r); }
    return s;
  };
  const appendRight = (b) => {
    let shift = rightShift(all.contour, b);
    if (shift === -Infinity) {
      const right = Math.max(...[...all.contour.values()].map((c) => c[1]));
      const left = Math.min(...[...b.contour.values()].map((c) => c[0]));
      shift = right + gap - left;
    }
    shiftBlock(b, shift);
    mergeInto(all, b);
    note(b);
  };

  // In-law blocks: each goes on the side of the tree that brings its
  // cross-reference nearest its target. Blocks placed earlier push later
  // ones outward, so try every order (there are only ever a few) and keep
  // the one with the least total distance.
  const linked = [];
  let rest = [];
  for (const b of blocks.slice(1)) {
    const ln = link(b);
    if (ln) linked.push({ b, ln }); else rest.push(b);
  }
  const plan = (order) => {
    const contour = new Map([...all.contour].map(([k, c]) => [k, [...c]]));
    let cost = 0;
    const shifts = [];
    for (const { b, ln } of order) {
      let pick = null;
      for (const shift of [rightShift(contour, b), leftShift(contour, b)]) {
        if (!Number.isFinite(shift)) continue;
        const d = Math.abs(ln.from.x + shift - ln.to);
        if (!pick || d < pick.d) pick = { shift, d };
      }
      if (!pick) return null;
      cost += pick.d;
      shifts.push(pick.shift);
      for (const [k, [l, r]] of b.contour) extend(contour, k, l + pick.shift, r + pick.shift);
    }
    return { order, shifts, cost };
  };
  const orders = (list) => (list.length <= 1 ? [list]
    : list.flatMap((x, i) => orders([...list.slice(0, i), ...list.slice(i + 1)]).map((o) => [x, ...o])));
  let best = null;
  if (linked.length) {
    const candidates = linked.length <= 6 ? orders(linked) : [linked];
    for (const o of candidates) {
      const p = plan(o);
      if (p && (!best || p.cost < best.cost)) best = p;
    }
  }
  if (best) {
    best.order.forEach(({ b }, i) => { shiftBlock(b, best.shifts[i]); mergeInto(all, b); note(b); });
  } else {
    rest = [...linked.map((x) => x.b), ...rest];
  }
  // Anything not joined to the rest (should be rare) goes on the right.
  for (const b of rest) appendRight(b);
  return finish(all, { mode: 'all' });
}
