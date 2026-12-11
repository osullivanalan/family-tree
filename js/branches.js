// The "Branches" outline: the whole family as an indented list, reading top to
// bottom. Pure: builds a plain data structure from the model, so node:test can
// check it. branches-view.js draws it.
//
// buildOutline(model) returns
//   { root, sections: [Section], placement, unionInfo, familyOf }
//   Section:  { key, kind: 'main' | 'family' | 'other', unionId, spouses: [ids], nodes: [Node] }
//   Node:     { id, row, ref?: true, unions: [UnionNode] }   (ref: shown in full elsewhere)
//   UnionNode:{ id, partner, partnerRef, children: [Node], again?: true }
//   placement: Map(personId -> { section, path: [unionIds to open], as: 'person' | 'partner', row })
//   unionInfo: Map(unionId -> { children, descendants, section })
//   familyOf:  Map(spouseId -> section key of the family they married in from)
//
// Every person appears exactly once in full: as a person row (blood relatives
// and the people at the top of each family) or on a partner line (people who
// married in). Anywhere else they appear as a reference to that place.

// The couple the main outline starts from: the parentless couple with the most
// descendants, earliest first on a tie.
export function mainRootUnion(model) {
  let best = null;
  for (const u of model.unions.values()) {
    if (!(u.partners || []).length) continue;
    if (u.partners.some((p) => model.parentUnion.has(p))) continue;
    const n = descendantsOfUnion(model, u).size;
    const year = Math.min(...u.partners.map((p) => birthYear(model.get(p))));
    if (!best || n > best.n || (n === best.n && year < best.year)) best = { u, n, year };
  }
  return best?.u || null;
}

function birthYear(p) {
  const m = /(\d{4})/.exec(String(p?.born || ''));
  return m ? Number(m[1]) : Infinity;
}

function descendantsOfUnion(model, u) {
  const out = new Set();
  const stack = [...(u.children || [])];
  while (stack.length) {
    const id = stack.pop();
    if (out.has(id)) continue;
    out.add(id);
    stack.push(...model.childrenOf(id));
  }
  return out;
}

// The parentless unions at the top of someone's ancestry.
function topUnions(model, id) {
  const tops = [];
  const seen = new Set();
  const stack = [id];
  while (stack.length) {
    const cur = stack.pop();
    const u = model.parentUnion.get(cur);
    if (!u || seen.has(u.id)) continue;
    seen.add(u.id);
    const parents = (u.partners || []).filter((p) => model.get(p));
    if (!parents.some((p) => model.parentUnion.has(p))) { tops.push(u); continue; }
    stack.push(...parents);
  }
  return tops;
}

export function buildOutline(model) {
  const placement = new Map();
  const unionInfo = new Map();
  const familyOf = new Map();
  const walkedUnions = new Set();
  const sections = [];
  const marriedIn = []; // partners placed in full who have known parents

  function walkSection(section, startUnion) {
    const inScope = descendantsOfUnion(model, startUnion);
    const row = (id, ref) => `${section.key}:${ref ? 'ref:' : ''}${id}`;

    function personNode(id, path) {
      if (placement.has(id)) {
        if (section.kind === 'family' && !familyOf.has(id)) familyOf.set(id, section.key);
        if (section.kind === 'family' && !section.spouses.includes(id)) section.spouses.push(id);
        return { id, row: row(id, true), ref: true, unions: [] };
      }
      const r = row(id, false);
      placement.set(id, { section: section.key, path, as: 'person', row: r });
      const node = { id, row: r, unions: [] };
      for (const u of model.unionsFor(id)) {
        const partner = (u.partners || []).find((x) => x !== id && model.get(x)) || null;
        if (walkedUnions.has(u.id)) {
          // Two relatives married to each other: the children are listed once, under the first.
          node.unions.push({ id: u.id, partner, partnerRef: true, children: [], again: true });
          continue;
        }
        walkedUnions.add(u.id);
        let partnerRef = false;
        if (partner) {
          if (placement.has(partner) || inScope.has(partner)) partnerRef = true;
          else {
            placement.set(partner, { section: section.key, path, as: 'partner', row: r });
            if (model.parentUnion.has(partner)) marriedIn.push(partner);
          }
        }
        const children = (u.children || []).filter((c) => model.get(c)).map((c) => personNode(c, [...path, u.id]));
        const un = { id: u.id, partner, partnerRef, children };
        unionInfo.set(u.id, { children: children.length, descendants: countDescendants(children), section: section.key });
        node.unions.push(un);
      }
      return node;
    }

    const lead = (startUnion.partners || []).find((p) => model.get(p));
    section.nodes.push(personNode(lead, []));
    // A parentless partner of the top couple with other marriages of their own.
    for (const p of startUnion.partners || []) {
      if (p === lead || !model.get(p)) continue;
      for (const u of model.unionsFor(p)) {
        if (walkedUnions.has(u.id)) continue;
        const n = { id: p, row: row(p, true), ref: true, unions: [] };
        walkedUnions.add(u.id);
        const partner = (u.partners || []).find((x) => x !== p && model.get(x)) || null;
        if (partner && !placement.has(partner)) placement.set(partner, { section: section.key, path: [], as: 'partner', row: n.row });
        const children = (u.children || []).filter((c) => model.get(c)).map((c) => personNode(c, [u.id]));
        unionInfo.set(u.id, { children: children.length, descendants: countDescendants(children), section: section.key });
        n.unions.push({ id: u.id, partner, partnerRef: !!partner && placement.get(partner)?.row !== n.row, children });
        section.nodes.push(n);
      }
    }
  }

  const root = mainRootUnion(model);
  if (root) {
    const main = { key: 'main', kind: 'main', unionId: root.id, spouses: [], nodes: [] };
    sections.push(main);
    walkSection(main, root);
  }
  // Families that married in, in the order their people appear.
  for (let i = 0; i < marriedIn.length; i++) {
    for (const top of topUnions(model, marriedIn[i])) {
      if (walkedUnions.has(top.id)) continue;
      const sec = { key: `fam-${top.id}`, kind: 'family', unionId: top.id, spouses: [], nodes: [] };
      sections.push(sec);
      walkSection(sec, top);
    }
  }
  // Anyone not reached yet (not connected to the family): a last section each.
  for (const id of model.people.keys()) {
    if (placement.has(id)) continue;
    let top = model.parentUnion.get(id);
    if (top) top = topUnions(model, id)[0] || top;
    const u = top && !walkedUnions.has(top.id) ? top : { id: `solo-${id}`, partners: [id], children: [] };
    const sec = { key: `other-${u.id}`, kind: 'other', unionId: u.id, spouses: [], nodes: [] };
    sections.push(sec);
    walkSection(sec, u);
    if (!placement.has(id)) { // still not placed (its union was walked oddly): place directly
      placement.set(id, { section: sec.key, path: [], as: 'person', row: `${sec.key}:${id}` });
      sec.nodes.push({ id, row: `${sec.key}:${id}`, unions: [] });
    }
  }
  return { root: root?.id || null, sections, placement, unionInfo, familyOf };
}

function countDescendants(children) {
  let n = 0;
  for (const c of children) {
    if (c.ref) continue;
    n += 1;
    for (const u of c.unions) n += countDescendants(u.children);
  }
  return n;
}

// Unions to open so that a person's place in the outline can be seen.
export function pathTo(outline, id) {
  return outline.placement.get(id)?.path || [];
}

// The initial open set for a viewer: their line from the top down to them,
// everything below them, and the small married-in family outlines.
export function initialOpen(outline, model, viewerId) {
  const open = new Set(pathTo(outline, viewerId));
  const stack = [viewerId];
  const seen = new Set();
  while (stack.length) {
    const id = stack.pop();
    if (seen.has(id)) continue;
    seen.add(id);
    for (const u of model.unionsFor(id)) {
      if ((u.children || []).length) open.add(u.id);
      stack.push(...u.children);
    }
  }
  for (const [uid, info] of outline.unionInfo) if (info.section !== 'main') open.add(uid);
  return open;
}

// Every union with children: for "Open all".
export function allUnions(outline) {
  return new Set([...outline.unionInfo].filter(([, i]) => i.children > 0).map(([uid]) => uid));
}

// Filter: keep rows that match, plus the rows above them for context.
// matches(personId) decides a match. Returns { rows: Set(row keys), open: Set(union ids), count }.
export function filterOutline(outline, matches) {
  const rows = new Set();
  const open = new Set();
  let count = 0;
  const visit = (node) => {
    let hit = matches(node.id);
    for (const u of node.unions) {
      if (u.partner && !u.partnerRef && matches(u.partner)) { hit = true; count++; }
      let below = false;
      for (const c of u.children) if (visit(c)) below = true;
      if (below) open.add(u.id);
      if (below) hit = hit || 'context';
    }
    if (matches(node.id)) count++;
    if (hit) rows.add(node.row);
    return !!hit;
  };
  for (const s of outline.sections) for (const n of s.nodes) visit(n);
  return { rows, open, count };
}

// Every person id shown in full, in outline order (for tests and checks).
export function fullPlacements(outline) {
  const out = [];
  const visit = (node) => {
    if (!node.ref) out.push(node.id);
    for (const u of node.unions) {
      if (u.partner && !u.partnerRef && !u.again) out.push(u.partner);
      for (const c of u.children) visit(c);
    }
  };
  for (const s of outline.sections) for (const n of s.nodes) visit(n);
  return out;
}
