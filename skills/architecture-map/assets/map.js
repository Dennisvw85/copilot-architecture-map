/* D (the map), ICONS and L (labels) are filled in by build.py. */
const $ = q => document.querySelector(q), body = document.body, root = document.documentElement;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const index = list => Object.fromEntries((list || []).map(x => [x.id, x]));
const comps = index(D.components), zones = index(D.zones), links = index(D.connections), roles = index(D.roles);
const story = D.story || [], risks = D.risks || [], envs = D.environments || [], routes = D.routes;
const steps = index(routes?.steps), questions = routes?.examples || [], nodes = index(routes?.nodes);
const parentLine = Object.fromEntries((routes?.lines || []).map(l => [l.to, l]));
const DECIDER_COLOR = {agent: 'edit', rule: 'read', user: 'use', human: 'manage'};
const LINE_COLOR = {public: 'read', internal: 'use', confidential: 'edit', sensitive: 'manage'};
const hasData = c => c.data?.class && c.data.class != 'none';
const VIEWS = ['overview', story.length && 'story', routes && 'routes', D.roles?.length && 'permissions', D.components.some(hasData) && 'data',
  D.components.some(c => c.cost) && 'cost', risks.length && 'risks', envs.length && 'environments', 'documentation'].filter(Boolean);
const hash = new URLSearchParams(location.hash.slice(1));
/* What is selected now. question is an index in questions, node an id in the tree. */
let view = 'overview', comp = null, link = null, step = 0, question = null, node = null, routeOnMap = false, role = D.roles?.[0]?.id, dataClass = null, cam = {x: 0, y: 0, s: 1};

/* ---------- fixed texts ---------- */
const headline = [D.customer, D.version, D.date, D.example && L.exampleNote].filter(Boolean);
$('#title').textContent = D.title;
$('#subtitle').textContent = headline.join('  |  ');
$('#footer').innerHTML = `<span>${esc([D.title, ...headline].join('  |  '))}</span><span>${esc(D.author)}</span>`;
$('#tabs').innerHTML = VIEWS.map(v => `<button role="tab" data-view="${v}">${esc(L[v])}</button>`).join('');
$('#names').innerHTML = D.components.map(c => `<option value="${esc(c.name)}">`).join('');
$('#search').placeholder = L.search; $('#search').setAttribute('aria-label', L.search);
$('#print').textContent = L.print; $('#present').textContent = L.present; $('#fit').textContent = L.fit; $('#back').textContent = L.previous;
$('#in').setAttribute('aria-label', L.zoomIn); $('#out').setAttribute('aria-label', L.zoomOut);

/* ---------- drawing the map ---------- */
const stage = $('#stage'), tree = $('#tree'), canvas = $('#canvas'), size = D.size;
stage.style.width = size.w + 'px'; stage.style.height = size.h + 'px';

/* Turns points into a path with rounded corners. */
const path = p => {
  let s = `M${p[0]}`;
  for (let i = 1; i < p.length; i++) {
    const a = p[i - 1], b = p[i], c = p[i + 1];
    if (!c) { s += `L${b}`; break; }
    const r = Math.min(11, Math.hypot(b[0] - a[0], b[1] - a[1]) / 2, Math.hypot(c[0] - b[0], c[1] - b[1]) / 2);
    const towards = (q, t) => { const l = Math.hypot(t[0] - q[0], t[1] - q[1]) || 1; return [q[0] + (t[0] - q[0]) / l * r, q[1] + (t[1] - q[1]) / l * r]; };
    s += `L${towards(b, a)}Q${b} ${towards(b, c)}`;
  }
  return s;
};
const drawn = D.connections.filter(k => k.points?.length);
const taken = [];
const crossesLine = (q, id, w, h) => drawn.some(k => k.id != id && k.points.some((b, i) => {
  if (!i) return false;
  const a = k.points[i - 1];
  return Math.min(a[0], b[0]) < q.x + w / 2 && Math.max(a[0], b[0]) > q.x - w / 2 && Math.min(a[1], b[1]) < q.y + h / 2 && Math.max(a[1], b[1]) > q.y - h / 2;
}));
/* Finds the spot with the least overlap for a label, as close to its own line as possible. */
const findSpot = (p, w, h, id, lit) => {
  let best, lowest = 1e9;
  const touches = (q, x, y, b, v) => Math.abs(x - q.x) < (w + b) / 2 + 3 && Math.abs(y - q.y) < (h + v) / 2 + 3;
  const beside = h > 26 ? [[0, 0], [w / 2 + 12, 0], [-w / 2 - 12, 0], [0, h / 2 + 8], [0, -h / 2 - 8], [0, size.ch / 2 + 18], [0, -size.ch / 2 - 18]] : [[0, 0]];
  for (let i = 1; i < p.length; i++) {
    const a = p[i - 1], b = p[i], length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    for (const t of [.5, .35, .65, .2, .8]) for (const [dx, dy] of beside) {
      const q = {x: a[0] + (b[0] - a[0]) * t + dx, y: a[1] + (b[1] - a[1]) * t + dy};
      let cost = Math.hypot(dx, dy) * .5 + Math.abs(t - .5) * 20 - length * .03;
      for (const o of taken) if (touches(q, o.x, o.y, o.w, o.h)) cost += 1000;
      for (const o of D.components) if (touches(q, o.x + size.cw / 2, o.y + size.ch / 2, size.cw, size.ch)) cost += !lit || lit.has(o.id) ? 600 : 60;
      if (crossesLine(q, id, w, h)) cost += 30;
      if (cost < lowest) { lowest = cost; best = q; }
    }
  }
  return best;
};
const numbers = {};
story.forEach((s, i) => (s.connections || []).forEach(k => numbers[k] ??= i + 1));
for (const k of drawn) if (numbers[k.id]) { k.dot = findSpot(k.points, 26, 26, k.id); taken.push({...k.dot, w: 26, h: 26, id: k.id}); }

const image = c => `<i><img alt="" src="${ICONS[c.icon]}"></i>`;
const box = (x, y, w, h) => `left:${x}px;top:${y}px;width:${w}px;height:${h}px`;
stage.innerHTML = D.zones.map(z => `<div class="zone${z.band ? ' band' : ''}" style="${box(z.x, z.y, z.w, z.h)};--k:${esc(z.color)}"><div><b>${esc(z.name)}</b><span>${esc(z.subtitle)}</span></div></div>`).join('')
  + `<svg width="${size.w}" height="${size.h}">`
  + drawn.map(k => `<path class="line" data-link="${esc(k.id)}" d="${path(k.points)}"/><path class="hit" data-link="${esc(k.id)}" d="${path(k.points)}"/>`).join('')
  + drawn.filter(k => k.dot).map(k => `<g class="nr-dot" data-link="${esc(k.id)}" transform="translate(${k.dot.x} ${k.dot.y})"><circle r="13"/><text y="5">${numbers[k.id]}</text></g>`).join('') + '</svg>'
  + D.components.map(c => `<button class="card" data-comp="${esc(c.id)}" style="${box(c.x, c.y, size.cw, size.ch)}">${image(c)}<span><b>${esc(c.name)}</b><small>${esc(c.short)}</small></span><em></em></button>`).join('')
  + `<svg id="labels" width="${size.w}" height="${size.h}"></svg>`;

/* ---------- drawing the routes ---------- */
if (routes) {
  const m = routes.size; tree.style.width = m.w + 'px'; tree.style.height = m.h + 'px';
  const card = n => {
    const s = steps[n.step], c = comps[s.component];
    if (n.reference) return `<span><b>${esc(L.continueAt)} ${esc(s.title)}</b></span>`;
    return (c ? image(c) : '') + `<span><b>${esc(s.title)}</b>${s.kind != 'question' && s.connector ? `<small>${esc(s.connector)}</small>` : ''}</span>`
      + (s.kind == 'question' ? `<em class="tag" style="--m:var(--${DECIDER_COLOR[s.decides]})">${esc(L['by_' + s.decides])}</em>` : '');
  };
  tree.innerHTML = `<svg width="${m.w}" height="${m.h}">${routes.lines.map((l, i) => `<path class="line" data-i="${i}" d="${path(l.points)}"/>`).join('')}</svg>`
    + routes.lines.map((l, i) => { const p = l.points.at(-1); return l.when ? `<div class="when" data-i="${i}" style="left:${p[0] - 134}px;top:${p[1]}px">${esc(l.when)}</div>` : ''; }).join('')
    + routes.nodes.map(n => `<button class="card is-${n.reference ? 'reference' : steps[n.step].kind}" data-node="${esc(n.id)}" style="${box(n.x, n.y, m.cw, n.h)}">${card(n)}</button>`).join('');
}
/* Arrow heads live outside the map and the tree, because browsers do not draw markers from a hidden svg. */
body.insertAdjacentHTML('beforeend', `<svg width="0" height="0" style="position:absolute"><defs>${['wire', 'accent', 'use', 'read', 'edit', 'manage'].map(m => { const w = m == 'wire' ? 8 : 15; return `<marker id="tip-${m}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="${w}" markerHeight="${w}" markerUnits="userSpaceOnUse" orient="auto"><path d="M0 0L10 5L0 10Z" fill="var(--${m})"/></marker>`; }).join('')}</defs></svg>`);

/* The chosen route as tree nodes: from an example question, or everything before the clicked step. */
const trail = () => {
  const ns = [], ls = new Set;
  if (question != null) {
    const r = questions[question].route; let now = r[0]; ns.push(now);
    for (const target of r.slice(1)) {
      const l = routes.lines.find(l => l.from == now && l.target == target);
      if (!l) break;
      ls.add(l); ns.push(l.to); now = nodes[l.to].reference ? target : l.to;
    }
  } else if (node) {
    let n = node; ns.push(n);
    while (parentLine[n]) { ls.add(parentLine[n]); n = parentLine[n].from; ns.unshift(n); }
  }
  return {ns, ls};
};
const identityOf = s => s.identity || [...new Set((s.connections || []).map(i => links[i].identity).filter(Boolean))].join(', ');

/* ---------- camera ---------- */
const move = smooth => { const t = view == 'routes' ? tree : stage; t.classList.toggle('smooth', !!smooth); t.style.transform = `translate(${cam.x}px,${cam.y}px) scale(${cam.s})`; };
const frame = (x, y, w, h, max, smooth = true) => {
  const d = canvas.getBoundingClientRect(), bar = $('#options').offsetHeight, top = bar ? bar + 18 : 18;
  cam.s = Math.min(max, (d.width - 36) / w, (d.height - top - 22) / h);
  cam.x = (d.width - w * cam.s) / 2 - x * cam.s; cam.y = top + (d.height - top - 18 - h * cam.s) / 2 - y * cam.s;
  move(smooth);
};
const frameAll = (smooth = true) => { const m = view == 'routes' ? routes.size : size; frame(-4, -14, m.w + 8, m.h + 18, 2, smooth); };
const frameTrail = () => {
  const l = trail().ns.map(i => nodes[i]);
  if (!l.length) return frameAll();
  const x = Math.min(...l.map(n => n.x)) - 30, y = Math.min(...l.map(n => n.y)) - 40;
  frame(x, y, Math.max(...l.map(n => n.x)) + routes.size.cw + 30 - x, Math.max(...l.map(n => n.y + n.h)) + 40 - y, 1.3);
};
const frameComps = (ids, smooth = true) => {
  const l = ids.map(i => comps[i]).filter(Boolean);
  if (!l.length) return frameAll(smooth);
  const x = Math.min(...l.map(c => c.x)) - 110, y = Math.min(...l.map(c => c.y)) - 80;
  frame(x, y, Math.max(...l.map(c => c.x)) + size.cw + 110 - x, Math.max(...l.map(c => c.y)) + size.ch + 80 - y, 1.35, smooth);
};

/* ---------- colours per view ---------- */
function paintTree() {
  const {ns, ls} = trail(), some = ns.length > 0, set = new Set(ns);
  tree.querySelectorAll('.card').forEach(e => { const i = e.dataset.node; e.classList.toggle('dim', some && !set.has(i)); e.classList.toggle('chosen', i == node); });
  tree.querySelectorAll('.line').forEach(e => {
    const on = ls.has(routes.lines[e.dataset.i]);
    e.classList.toggle('on', on); e.classList.toggle('run', on); e.classList.toggle('dim', some && !on);
    e.style.markerEnd = `url(#tip-${on ? 'accent' : 'wire'})`;
  });
  tree.querySelectorAll('.when').forEach(e => e.classList.toggle('dim', some && !ls.has(routes.lines[e.dataset.i])));
}
function paint() {
  if (view == 'routes') return paintTree();
  const on = new Set, lit = new Map, tags = {}; let filter = false;
  const light = i => { lit.set(i, 'accent'); on.add(links[i].from).add(links[i].to); };
  const s = view == 'story' ? story[step] : null;
  if (s) { filter = true; (s.components || []).forEach(i => on.add(i)); (s.connections || []).forEach(light); }
  else if (view == 'permissions') {
    filter = true;
    for (const c of D.components) { const p = (c.permissions || []).find(p => p.role == role); if (p) { on.add(c.id); tags[c.id] = [L[p.level], p.level]; } }
  } else if (view == 'data') {
    filter = !!dataClass;
    for (const c of D.components) if (hasData(c)) { tags[c.id] = [L[c.data.class], c.data.class]; if (c.data.class == dataClass) on.add(c.id); }
    for (const k of drawn) if (LINE_COLOR[k.class] && (!dataClass || k.class == dataClass)) lit.set(k.id, LINE_COLOR[k.class]);
  } else if (view == 'cost') { for (const c of D.components) if (c.cost) tags[c.id] = [c.cost.model, c.cost.type]; }
  else if (view == 'risks') {
    filter = true;
    /* The highest severity is written last, so it wins. */
    for (const level of ['low', 'medium', 'high']) for (const r of risks) if (r.severity == level) for (const i of r.components || []) { on.add(i); tags[i] = [L['risk_' + level], level, 1]; }
  }
  if (routeOnMap) { filter = true; for (const n of trail().ns) { const s = steps[nodes[n].step]; if (s.component) on.add(s.component); (s.connections || []).forEach(light); } }
  if (comp && view != 'story') {
    lit.clear();
    for (const k of drawn) if (k.from == comp || k.to == comp) { lit.set(k.id, 'accent'); if (view == 'overview') on.add(k.from).add(k.to); }
    if (view == 'overview') { filter = true; on.add(comp); }
  }
  if (link) { lit.clear(); lit.set(link, 'accent'); if (view == 'overview') { filter = true; on.clear(); on.add(links[link].from).add(links[link].to); } }
  const busy = filter || lit.size > 0, moving = view == 'story' || comp || link || routeOnMap;
  stage.querySelectorAll('.card').forEach(e => {
    const i = e.dataset.comp, t = tags[i], em = e.querySelector('em');
    e.classList.toggle('dim', filter && !on.has(i)); e.classList.toggle('chosen', i == comp || !!s?.components?.includes(i));
    em.className = t ? 'tag' + (t[2] ? ' solid' : '') : ''; em.style.cssText = t ? `--m:var(--${t[1]})` : ''; em.textContent = t ? t[0] : '';
  });
  stage.querySelectorAll('.line').forEach(e => {
    const color = lit.get(e.dataset.link);
    e.classList.toggle('on', !!color); e.classList.toggle('run', !!color && !!moving); e.classList.toggle('dim', !color && busy);
    e.style.setProperty('--s', color ? `var(--${color})` : ''); e.style.markerEnd = `url(#tip-${color || 'wire'})`;
  });
  stage.querySelectorAll('.nr-dot').forEach(e => { e.classList.toggle('dim', busy && !lit.has(e.dataset.link)); e.style.display = routeOnMap || moving && lit.has(e.dataset.link) ? 'none' : ''; });
  const out = [];
  if (moving) {
    const all = taken.splice(0); taken.push(...all.filter(o => !lit.has(o.id)));
    for (const i of lit.keys()) {
      const k = links[i];
      if (!k.points?.length) continue;
      const w = k.what.length * 7.9 + 22, q = findSpot(k.points, w, 28, k.id, on);
      taken.push({...q, w, h: 28});
      out.push(`<g class="label" transform="translate(${q.x} ${q.y})"><rect x="${-w / 2}" y="-14" width="${w}" height="28" rx="14"/><text y="5">${esc(k.what)}</text></g>`);
    }
    taken.length = 0; taken.push(...all);
  }
  $('#labels').innerHTML = out.join('');
}

/* ---------- side panel ---------- */
const row = (title, text, before, attr) => { const t = attr ? 'button' : 'div'; return `<${t} class="row" ${attr || ''}>${before || ''}<b>${title}</b>${text ? `<span>${text}</span>` : ''}</${t}>`; };
const level = (text, color) => `<em class="level" style="--m:var(--${color})">${esc(text)}</em>`;
const list = o => `<dl>${Object.entries(o).filter(([, v]) => v).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>`;
const part = (title, content) => content ? `<h3>${esc(title)}</h3>${content}` : '';
const costRows = cs => cs.map(c => row(esc(c.name), esc(c.cost.note), '', `data-go="${esc(c.id)}"`)).join('');
const decider = s => s.decides && L['by_' + s.decides];

function routePanel() {
  const {ns} = trail(), s = node && steps[nodes[node].step];
  const passed = ns.filter(i => !nodes[i].reference).map((i, n) => {
    const s = steps[nodes[i].step], info = s.kind == 'question' ? [decider(s)] : [s.connector, identityOf(s)];
    return row(esc(s.title), info.filter(Boolean).map(esc).join('<br>'), `<span class="step-dot">${n + 1}</span>`, `data-node="${esc(i)}"`);
  }).join('');
  const buttons = view == 'routes' ? `<button class="big" data-map="1">${esc(L.showOnMap)}</button><button class="big second" data-tree="all">${esc(L.allRoutes)}</button>` : `<button class="big" data-tree="back">${esc(L.backToRoutes)}</button>`;
  if (question != null) return `<p class="sub">${esc(L.exampleQuestion)}</p><h2>${esc(questions[question].question)}</h2>${passed}${buttons}`;
  if (s) {
    const c = comps[s.component], next = routes.lines.filter(l => l.from == node);
    return (c ? `<div class="with-icon">${image(c)}<h2>${esc(s.title)}</h2></div>` : `<h2>${esc(s.title)}</h2>`) + `<p>${esc(s.text)}</p>`
      + list({[L.decides]: decider(s), [L.basedOn]: s.basedOn, [L.uses]: s.connector, [L.action]: s.action, [L.identity]: identityOf(s), [L.component]: c?.name})
      + part(L.whatNext, next.map(l => row(esc(l.when || L.always), esc(steps[l.target].title), '', `data-node="${esc(l.to)}"`)).join(''))
      + (ns.length > 1 ? part(L.howHere, passed) : '') + buttons;
  }
  return `<h2>${esc(L.routesTitle)}</h2><p>${esc(routes.description)}</p><p class="sub">${esc(L.routesHint)}</p>`
    + part(L.whoDecides, Object.keys(DECIDER_COLOR).filter(w => routes.steps.some(s => s.decides == w)).map(w => row(`<span class="dot" style="--m:var(--${DECIDER_COLOR[w]})"></span>${esc(L['by_' + w])}`, esc(L['byText_' + w]))).join(''));
}
function linkPanel() {
  const k = links[link];
  return `<h2>${esc(k.what)}</h2><p class="sub">${esc(L.connection)}</p>` + list({[L.from]: comps[k.from].name, [L.to]: comps[k.to].name, [L.identity]: k.identity, [L.protocol]: k.protocol, [L.data]: L[k.class || 'unknown']})
    + part(L.components, [k.from, k.to].map(i => row(esc(comps[i].name), esc(comps[i].short), '', `data-go="${esc(i)}"`)).join(''));
}
function compPanel() {
  const c = comps[comp], own = D.connections.filter(k => k.from == comp || k.to == comp), hits = risks.filter(r => r.components?.includes(comp));
  return `<div class="with-icon">${image(c)}<div><h2>${esc(c.name)}</h2><div class="sub">${esc([zones[c.zone].name, L[c.status]].filter(Boolean).join(', '))}</div></div></div><p>${esc(c.what)}</p>`
    + part(L.where, c.where && list(c.where))
    + part(L.whoMay, (c.permissions || []).map(p => row(esc(roles[p.role].name), esc(p.via), level(L[p.level], p.level))).join(''))
    + part(L.data, hasData(c) && list({[L.kind]: c.data.kind, [L.sensitivity]: L[c.data.class], [L.storage]: c.data.region, [L.retention]: c.data.retention}))
    + part(L.cost, c.cost && list({[L.model]: c.cost.model, [L.note]: c.cost.note}))
    + part(L.security, c.security?.length && `<ul>${c.security.map(b => `<li>${esc(b)}</li>`).join('')}</ul>`)
    + part(L.risks, hits.map(r => row(esc(r.title), esc(r.mitigation), level(L[r.severity], r.severity))).join(''))
    + part(L.connections, own.map(k => row(esc(k.what), esc(k.from == comp ? `${L.toLower} ${comps[k.to].name}` : `${L.fromLower} ${comps[k.from].name}`) + (k.identity ? `<br>${esc(k.identity)}` : ''), '', `data-link="${esc(k.id)}"`)).join(''))
    + part(L.inRoutes, (routes?.steps || []).filter(s => s.component == comp).map(s => row(esc(s.title), esc(decider(s) || s.connector), '', `data-node="${esc(s.id)}"`)).join(''))
    + part(L.perEnvironment, c.perEnvironment && envs.length && list(Object.fromEntries(envs.map(e => [e.name, c.perEnvironment[e.id]]))))
    + part(L.ownership, (c.owner || c.source) && list({[L.owner]: c.owner, [L.source]: c.source}));
}
const PANELS = {
  permissions() {
    const r = roles[role], l = D.components.map(c => [c, (c.permissions || []).find(p => p.role == role)]).filter(x => x[1]);
    return `<h2>${esc(r.name)}</h2><p>${esc(r.description)}</p>${list({[L.group]: r.group})}` + part(L.accessTo.replace('{n}', l.length), l.map(([c, p]) => row(esc(c.name), esc(p.via), level(L[p.level], p.level), `data-go="${esc(c.id)}"`)).join(''));
  },
  risks: () => `<h2>${esc(L.risksTitle)}</h2><p class="sub">${esc(L.risksHint)}</p>` + risks.map((r, i) => row(esc(r.title), `${esc(r.mitigation)}<br>${esc([r.owner, L[r.status || 'open']].filter(Boolean).join(', '))}`, level(L[r.severity], r.severity), `data-risk="${i}"`)).join(''),
  data: () => `<h2>${esc(L.dataTitle)}</h2><p class="sub">${esc(L.dataHint)}</p>` + D.components.filter(c => hasData(c) && (!dataClass || c.data.class == dataClass)).map(c => row(esc(c.name), esc([c.data.kind, c.data.region, c.data.retention].filter(Boolean).join(' | ')), level(L[c.data.class], c.data.class), `data-go="${esc(c.id)}"`)).join(''),
  cost: () => `<h2>${esc(L.costTitle)}</h2><p class="sub">${esc(L.costHint)}</p>` + ['usage', 'fixed', 'included'].map(t => part(L[t], costRows(D.components.filter(c => c.cost?.type == t)))).join(''),
  overview: () => `<h2>${esc(L.atAGlance.replace('{title}', () => D.title))}</h2><p>${esc(D.summary)}</p><div class="counts">${[[D.components.length, L.nComponents], [D.connections.length, L.nConnections], [risks.filter(r => r.status != 'covered').length, L.nRisks]].map(([n, t]) => `<div><b>${n}</b>${esc(t)}</div>`).join('')}</div><p class="sub">${esc(L.clickHint)}${story.length ? ' ' + esc(L.numbersHint) : ''}</p>`
    + part(L.decisions, (D.decisions || []).map(b => row(esc(b.decision), esc(b.why))).join(''))
};
function showPanel() {
  $('#panel').scrollTop = 0;
  $('#panel').innerHTML = view == 'routes' || routeOnMap && !comp && !link ? routePanel() : link ? linkPanel() : comp ? compPanel() : (PANELS[view] || PANELS.overview)();
}

/* ---------- buttons above the map ---------- */
function showOptions() {
  const pick = (attr, value, on, text, color) => `<button data-${attr}="${esc(value)}" aria-pressed="${on}">${color ? `<span class="dot" style="--m:var(--${color})"></span>` : ''}${esc(text)}</button>`;
  const legend = keys => `<div class="legend">${keys.map(k => `<span><span class="dot" style="--m:var(--${k})"></span>${esc(L[k])}</span>`).join('')}</div>`;
  $('#options').innerHTML = view == 'routes' ? questions.map((q, i) => pick('question', i, i == question, q.question)).join('')
    : view == 'permissions' ? D.roles.map(r => pick('role', r.id, r.id == role, r.name)).join('')
    : view == 'data' ? [...new Set(D.components.filter(hasData).map(c => c.data.class))].map(c => pick('class', c, c == dataClass, L[c], c)).join('')
    : view == 'cost' ? legend(['usage', 'fixed', 'included']) : view == 'risks' ? legend(['high', 'medium', 'low']) : '';
}

/* ---------- environments and documentation ---------- */
const pill = (text, color) => `<span class="pill" style="--m:var(--${color})">${esc(text)}</span>`;
const bold = (text, under) => `<b>${esc(text)}</b>${under ? `<br><span class="sub">${esc(under)}</span>` : ''}`;
const table = (head, rows, cls = '') => `<table class="${cls}"><thead><tr>${head.map(x => `<th>${esc(x)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(x => `<td>${x}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
const envSheet = () => {
  const differs = D.components.filter(c => c.perEnvironment);
  return `<div class="environments" style="--n:${envs.length}">${envs.map(e => `<section><h3>${esc(e.name)}</h3><p>${esc(e.purpose)}</p>${list({[L.type]: e.type, [L.access]: e.access})}${e.gate ? `<div class="gate"><b>${esc(L.gate)}</b><br>${esc(e.gate)}</div>` : ''}</section>`).join('')}</div>`
    + (differs.length ? `<div class="doc">${table([L.component, ...envs.map(e => e.name)], differs.map(c => [bold(c.name), ...envs.map(e => esc(c.perEnvironment[e.id]))]))}</div>` : '');
};
const documentation = () => {
  const block = (title, content) => `<section class="doc"><h3>${esc(title)}</h3>${content}</section>`, has = v => VIEWS.includes(v), owned = D.components.some(c => c.owner);
  let h = `<h2>${esc(L.documentation)}</h2><p>${esc(D.summary)}</p>`;
  h += block(L.components, table([L.component, L.place, L.whatItDoes, ...(owned ? [L.owner] : []), L.status], D.components.map(c => [bold(c.name, c.short), esc(zones[c.zone].name), esc(c.what), ...(owned ? [esc(c.owner)] : []), esc(L[c.status])])));
  if (routes) {
    h += block(L.routesTitle, `<p>${esc(routes.description)}</p>` + (questions.length ? table([L.exampleQuestion, L.route, L.uses], questions.map(q => [bold(q.question), q.route.map(i => esc(steps[i].title)).join(' → '), [...new Set(q.route.map(i => steps[i].connector).filter(Boolean))].map(esc).join('<br>')])) : ''));
    h += block(L.stepsTitle, table([L.step, L.explanation, L.uses, L.identity, L.after], routes.steps.map(s => [bold(s.title, decider(s)), esc(s.text), esc(s.connector) + (s.action ? `<br><span class="sub">${esc(s.action)}</span>` : ''), esc(s.kind == 'action' || s.connector ? identityOf(s) : ''), (s.next || []).map(o => `${o.when ? esc(o.when) + ': ' : ''}${esc(steps[o.step].title)}`).join('<br>')])));
  }
  if (has('permissions')) {
    h += block(L.permissions, table([L.component, ...D.roles.map(r => r.name)], D.components.filter(c => c.permissions?.length).map(c => [bold(c.name), ...D.roles.map(r => { const p = c.permissions.find(p => p.role == r.id); return p ? pill(L[p.level], p.level) : `<span class="sub">${esc(L.noAccess)}</span>`; })]), 'matrix'));
    h += block(L.rolesTitle, table([L.role, L.group, L.explanation], D.roles.map(r => [bold(r.name), esc(r.group), esc(r.description)])));
  }
  if (D.connections.length) h += block(L.connections, table([L.from, L.to, L.what, L.identity, L.data], D.connections.map(k => [esc(comps[k.from].name), esc(comps[k.to].name), esc(k.what) + (k.protocol ? `<br><span class="sub">${esc(k.protocol)}</span>` : ''), esc(k.identity), pill(L[k.class || 'unknown'], k.class || 'none')])));
  if (has('data')) h += block(L.data, table([L.component, L.kind, L.sensitivity, L.storage, L.retention], D.components.filter(hasData).map(c => [bold(c.name), esc(c.data.kind), pill(L[c.data.class], c.data.class), esc(c.data.region), esc(c.data.retention)])));
  if (has('cost')) h += block(L.cost, table([L.component, L.model, L.note], D.components.filter(c => c.cost).map(c => [bold(c.name), esc(c.cost.model), esc(c.cost.note)])));
  if (has('environments')) h += block(L.environments, envSheet());
  if (has('risks')) h += block(L.risks, table([L.risk, L.severity, L.mitigation, L.owner, L.status], risks.map(r => [bold(r.title), pill(L[r.severity], r.severity), esc(r.mitigation), esc(r.owner), esc(L[r.status || 'open'])])));
  if (D.decisions?.length) h += block(L.decisions, table([L.decision, L.why], D.decisions.map(x => [bold(x.decision), esc(x.why)])));
  return h;
};

/* ---------- navigation ---------- */
function showStep(smooth = true) {
  const s = story[step];
  paint();
  $('#step-nr').innerHTML = `${step + 1}<small> / ${story.length}</small>`; $('#step-title').textContent = s.title; $('#step-text').textContent = s.text;
  $('#back').disabled = !step; $('#next').textContent = step == story.length - 1 ? L.again : L.next;
  frameComps([...new Set([...(s.components || []), ...(s.connections || []).flatMap(i => [links[i].from, links[i].to])])], smooth);
}
const refresh = () => { showOptions(); paint(); showPanel(); };
function go(v, {keep, onMap, smooth = true} = {}) {
  view = v; link = null; routeOnMap = !!onMap;
  if (!keep) comp = null;
  if (v != 'routes' && !routeOnMap) question = node = null;
  const paper = v == 'environments' || v == 'documentation';
  body.classList.toggle('routes', v == 'routes'); body.classList.toggle('paper', paper); body.classList.toggle('story', v == 'story');
  document.querySelectorAll('nav button').forEach(b => b.setAttribute('aria-selected', b.dataset.view == v));
  if (paper) { $('#sheet').innerHTML = v == 'environments' ? `<h2>${esc(L.environmentsTitle)}</h2><p>${esc(L.environmentsHint)}</p>${envSheet()}` : documentation(); $('#sheet').scrollTop = 0; return; }
  refresh();
  if (v == 'story') showStep(smooth); else if (v == 'routes' && (question != null || node)) frameTrail(); else frameAll(smooth);
}
const pickNode = i => { const n = nodes[i]; if (!n) return; question = null; node = n.reference ? n.step : i; if (view != 'routes') return go('routes'); refresh(); };
const pickQuestion = i => { node = null; question = i; refresh(); frameTrail(); };
const pickComp = i => { comp = i; link = null; if (body.classList.contains('paper') || view == 'story' || view == 'routes') go('overview', {keep: true}); paint(); showPanel(); };
const turn = d => { step = (step + d + story.length) % story.length; showStep(); };
const zoomBy = (f, cx = canvas.clientWidth / 2, cy = canvas.clientHeight / 2, smooth) => { const s = Math.min(3, Math.max(.2, cam.s * f)); cam.x = cx - (cx - cam.x) * s / cam.s; cam.y = cy - (cy - cam.y) * s / cam.s; cam.s = s; move(smooth); };
const setTheme = t => { root.dataset.theme = t; $('#theme').textContent = t == 'dark' ? L.light : L.dark; };

$('#tabs').onclick = e => { const b = e.target.closest('[data-view]'); if (b) { if (b.dataset.view == 'story') step = 0; go(b.dataset.view); } };
$('#options').onclick = e => {
  const b = e.target.closest('button')?.dataset;
  if (!b) return;
  if (b.question) return pickQuestion(question == +b.question ? null : +b.question);
  if (b.role) role = b.role;
  if (b.class) dataClass = dataClass == b.class ? null : b.class;
  comp = link = null; refresh();
};
$('#panel').onclick = e => {
  const b = e.target.closest('button')?.dataset;
  if (!b) return;
  if (b.node) pickNode(b.node);
  else if (b.map) go('overview', {onMap: true});
  else if (b.tree) { if (b.tree == 'all') question = node = null; go('routes'); }
  else if (b.go) pickComp(b.go);
  else if (b.link) { link = b.link; paint(); showPanel(); }
  else if (b.risk) frameComps(risks[b.risk].components || []);
};
$('#back').onclick = () => turn(-1); $('#next').onclick = () => turn(1);
$('#fit').onclick = () => frameAll(); $('#in').onclick = () => zoomBy(1.25, undefined, undefined, true); $('#out').onclick = () => zoomBy(.8, undefined, undefined, true);
$('#theme').onclick = () => setTheme(root.dataset.theme == 'dark' ? 'light' : 'dark');
$('#print').onclick = () => print();
$('#present').onclick = () => {
  const on = body.classList.toggle('presenting'); $('#present').textContent = on ? L.stop : L.present;
  if (on) { root.requestFullscreen?.().catch(() => {}); if (story.length) { step = 0; go('story'); } } else if (document.fullscreenElement) document.exitFullscreen();
};
document.onfullscreenchange = () => { if (!document.fullscreenElement && body.classList.contains('presenting')) { body.classList.remove('presenting'); $('#present').textContent = L.present; } };
$('#search').oninput = e => {
  const q = e.target.value.trim().toLowerCase();
  if (q.length < 2) return;
  const c = D.components.find(c => c.name.toLowerCase() == q) || D.components.find(c => `${c.name} ${c.short || ''}`.toLowerCase().includes(q));
  if (c) pickComp(c.id);
};

/* Mouse, touch and trackpad */
const fingers = new Map; let travelled = 0, spread = 0;
canvas.onpointerdown = e => { if (e.target.closest('#zoom,#options')) return; fingers.set(e.pointerId, [e.clientX, e.clientY]); travelled = spread = 0; };
canvas.onpointermove = e => {
  const o = fingers.get(e.pointerId);
  if (!o) return;
  const dx = e.clientX - o[0], dy = e.clientY - o[1];
  travelled += Math.abs(dx) + Math.abs(dy); fingers.set(e.pointerId, [e.clientX, e.clientY]);
  if (fingers.size == 2) {
    const [a, b] = [...fingers.values()], now = Math.hypot(a[0] - b[0], a[1] - b[1]), d = canvas.getBoundingClientRect();
    if (spread) zoomBy(now / spread, (a[0] + b[0]) / 2 - d.left, (a[1] + b[1]) / 2 - d.top);
    spread = now; return;
  }
  if (travelled > 5) { canvas.classList.add('drag'); cam.x += dx; cam.y += dy; move(); }
};
window.onpointerup = window.onpointercancel = e => { fingers.delete(e.pointerId); spread = 0; canvas.classList.remove('drag'); };
canvas.onclick = e => {
  if (travelled > 5 || !e.target.isConnected || e.target.closest('#zoom,#options')) return;
  const n = e.target.closest('[data-node]'), c = e.target.closest('[data-comp]'), k = e.target.closest('.hit');
  if (n) return pickNode(n.dataset.node);
  if (view == 'routes') { if (question != null || node) { question = node = null; refresh(); } return; }
  if (c) return pickComp(c.dataset.comp);
  if (view == 'story') return;
  if (k) { comp = null; link = k.dataset.link; paint(); showPanel(); }
  else if (comp || link || routeOnMap) { comp = link = null; routeOnMap = false; paint(); showPanel(); }
};
canvas.addEventListener('wheel', e => {
  e.preventDefault();
  const d = canvas.getBoundingClientRect();
  if (e.ctrlKey || e.metaKey || Math.abs(e.deltaY) >= 60 && !e.deltaX) zoomBy(Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * .006), e.clientX - d.left, e.clientY - d.top);
  else { cam.x -= e.deltaX; cam.y -= e.deltaY; move(); }
}, {passive: false});
document.onkeydown = e => {
  if (e.target.matches('input')) return;
  const d = ['ArrowRight', 'PageDown'].includes(e.key) ? 1 : ['ArrowLeft', 'PageUp'].includes(e.key) ? -1 : 0;
  if (d && view == 'story') { e.preventDefault(); if (d > 0 || step) turn(d); }
  else if (d && view == 'routes' && questions.length) { e.preventDefault(); pickQuestion(question == null ? (d > 0 ? 0 : questions.length - 1) : (question + d + questions.length) % questions.length); }
  else if (e.key == 'Escape' && view != 'story' && !body.classList.contains('paper')) { comp = link = question = node = null; routeOnMap = false; refresh(); frameAll(); }
};
let lastSize = 0;
new ResizeObserver(() => {
  const s = canvas.clientWidth + canvas.clientHeight;
  if (!s || s == lastSize) return;
  lastSize = s; view == 'story' ? showStep(false) : view == 'routes' && (question != null || node) ? frameTrail() : frameAll(false);
}).observe(canvas);

/* Printing: first the map on one page, then the routes, then the documentation. */
let before;
window.onbeforeprint = () => {
  before = [root.dataset.theme, view]; setTheme('light');
  comp = link = question = node = null; routeOnMap = false;
  if (routes) paintTree();
  body.classList.remove('routes'); view = 'overview'; $('#options').innerHTML = ''; paint();
  const mm = 96 / 25.4, w = 275 * mm, h = 158 * mm;
  $('#sheet').innerHTML = documentation();
  if (routes) {
    const m = routes.size, f = Math.min(1, (w - 10) / m.w, 150 * mm / (m.h + 20)), e = document.createElement('section'), copy = tree.cloneNode(true);
    e.className = 'doc'; e.innerHTML = `<h3>${esc(L.routesTitle)}</h3><div class="tree-print" style="height:${(m.h + 20) * f}px"></div>`;
    copy.style.cssText = `display:block;position:absolute;left:0;top:18px;width:${m.w}px;height:${m.h}px;transform:none;zoom:${f}`;
    e.lastChild.append(copy); $('#sheet').prepend(e);
  }
  cam.s = Math.min((w - 10) / size.w, (h - 20) / size.h); cam.x = (w - size.w * cam.s) / 2; cam.y = 14; move();
};
window.onafterprint = () => { setTheme(before[0]); go(before[1]); };

/* ---------- start, with options from the address ---------- */
setTheme(hash.get('theme') == 'dark' ? 'dark' : 'light');
if (hash.has('plate')) body.classList.add('plate');
if (roles[hash.get('role')]) role = hash.get('role');
step = Math.min(story.length - 1, Math.max(0, (+hash.get('step') || 1) - 1));
go(VIEWS.includes(hash.get('view')) ? hash.get('view') : 'overview', {smooth: false});
if (comps[hash.get('select')]) pickComp(hash.get('select'));
