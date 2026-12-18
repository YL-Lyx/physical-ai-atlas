/* Physical AI Atlas: routing and views. Framework → route → method → module → project. */
(function () {
  const A = window.ATLAS;
  const { Api, esc } = window.Workspace;
  const $ = (s, r = document) => r.querySelector(s);
  const view = $('#view'), crumbs = $('#crumbs');
  const routeById = Object.fromEntries(A.routes.map((r) => [r.id, r]));
  const layerById = Object.fromEntries(A.layers.map((l) => [l.id, l]));
  const STATUS = { c: 'main idea', u: 'present', n: 'missing or implicit' };

  let ctl = null;          // active diagram controller
  let cleanups = [];       // teardown functions of the current view
  let pendingDir = null;   // transition direction for the next render

  /* ---------- navigation ---------- */

  function parse() {
    const h = location.hash.replace(/^#\/?/, '');
    const [path, q] = h.split('?');
    return { parts: path.split('/').filter(Boolean).map(decodeURIComponent), q: new URLSearchParams(q || '') };
  }

  function nav(hash, ev, dir) {
    if (location.hash === hash || (hash === '#/' && !location.hash)) return;
    dir = dir || 'in';
    const r = view.getBoundingClientRect();
    const x = ev && ev.clientX ? ev.clientX - r.left : r.width / 2;
    const y = ev && ev.clientY ? ev.clientY - r.top : r.height / 2;
    view.style.transformOrigin = `${x}px ${y}px`;
    view.classList.add(dir === 'in' ? 'leave-in' : 'leave-out');
    pendingDir = dir;
    setTimeout(() => { location.hash = hash; }, 200);
  }

  function parentHash() {
    const { parts } = parse();
    if (!parts.length) return null;
    if (parts[0] === 'm') {
      const m = A.methods[parts[1]];
      if (parts[2]) return `#/m/${parts[1]}`;
      return m ? `#/route/${m.route}` : '#/';
    }
    if (parts[0] === 'p') {
      const from = parse().q.get('from');
      if (parts[1] && from) return `#/m/${from}`;
      return parts[1] ? '#/p' : '#/';
    }
    return '#/';
  }

  function setCrumbs(list) {
    crumbs.innerHTML = list.map(([label, hash], i) => i === list.length - 1
      ? `<span aria-current="page">${esc(label)}</span>`
      : `<a href="${hash}" data-up="1">${esc(label)}</a>`).join('<span class="sep">›</span>');
  }
  crumbs.addEventListener('click', (ev) => {
    const a = ev.target.closest('a[data-up]');
    if (!a) return;
    ev.preventDefault();
    nav(a.getAttribute('href'), ev, 'out');
  });

  function moduleLabel(key) {
    const [mid, modid] = key.split('/');
    const m = A.methods[mid];
    if (!m) return null;
    return modid && m.mods[modid] ? `${m.t} · ${m.mods[modid].t}` : m.t;
  }

  /* ---------- shared view parts ---------- */

  function shell(o) {
    view.innerHTML = `<div class="v${o.cls ? ' ' + o.cls : ''}">
      <header class="vh"><div class="kick">${o.kick}</div><h1>${o.title}</h1><p class="lede">${o.lede || ''}</p>${o.extra || ''}</header>
      <div class="vp"></div>
      <div class="vd"></div>
      <div class="vs">${o.strip || ''}</div>
      <div class="co" hidden></div>
    </div>`;
    const parts = { vp: $('.vp', view), vd: $('.vd', view), vs: $('.vs', view), co: $('.co', view), lede: $('.lede', view), vh: $('.vh', view) };
    fit(parts);
    const onResize = () => fit(parts);
    window.addEventListener('resize', onResize);
    cleanups.push(() => window.removeEventListener('resize', onResize));
    return parts;
  }

  // Keep the diagram between the header and the bottom strip, whatever their heights.
  function fit(p) {
    const top = p.vh.offsetTop + p.vh.offsetHeight + 16;
    const strip = p.vs.childElementCount ? p.vs.offsetHeight + 30 : 18;
    p.vd.style.top = top + 'px';
    // Narrow windows have no room beside the title, so the player sits in its own row above the strip.
    const narrow = window.innerWidth <= 860;
    p.vp.style.bottom = narrow ? strip + 'px' : '';
    p.vd.style.bottom = strip + (narrow ? 48 : 0) + 'px';
  }

  function mount(spec, parts, onGo, label) {
    ctl = window.Engine.diagram(parts.vd, spec, { callout: parts.co, player: parts.vp, onGo, label });
    cleanups.push(() => { ctl.destroy(); ctl = null; });
    return ctl;
  }

  /* ---------- views ---------- */

  function vFramework() {
    setCrumbs([['Framework', '#/']]);
    const lede = 'Every approach to robot intelligence predicts something and uses the prediction to choose actions. Click a layer to see how it works, or pick a route to see which layers it builds.';
    const strip = A.routes.map((r) => `<button type="button" class="chip route" data-r="${r.id}"><b>${esc(r.name)}</b><span>${esc(r.full)}</span></button>`).join('');
    const p = shell({ kick: 'Physical AI Atlas', title: 'One loop behind every robot brain', lede, strip });
    const c = mount(A.framework, p, (id, ev) => nav(`#/layer/${id}`, ev), 'The shared loop: seven layers from goal to motor control');
    const layerIds = A.layers.map((l) => l.id);
    function show(r) {
      c.reset();
      for (const id of layerIds) {
        const g = c.nodes[id];
        g.classList.remove('st-c', 'st-u', 'st-n');
        if (r) { g.classList.add('st-' + r.fills[id][0]); c.setSub(id, r.fills[id][1]); } else c.setSub(id, null);
      }
      p.lede.innerHTML = r
        ? `<b>${esc(r.name)}.</b> ${esc(r.lede)} <span class="legend"><i class="lg c"></i>main idea <i class="lg u"></i>present <i class="lg n"></i>missing</span>`
        : lede;
    }
    p.vs.addEventListener('mouseover', (ev) => { const b = ev.target.closest('[data-r]'); if (b) show(routeById[b.dataset.r]); });
    p.vs.addEventListener('focusin', (ev) => { const b = ev.target.closest('[data-r]'); if (b) show(routeById[b.dataset.r]); });
    p.vs.addEventListener('mouseleave', () => show(null));
    p.vs.addEventListener('click', (ev) => { const b = ev.target.closest('[data-r]'); if (b) nav(`#/route/${b.dataset.r}`, ev); });
  }

  function vLayer(id) {
    const L = layerById[id];
    if (!L) return vMissing();
    setCrumbs([['Framework', '#/'], [`Layer ${L.n} · ${L.name}`, '']]);
    const i = A.layers.indexOf(L), prev = A.layers[i - 1], next = A.layers[i + 1];
    const strip = A.routes.map((r) => {
      const [s, t] = r.fills[id];
      return `<button type="button" class="chip how s-${s}" data-r="${r.id}" title="${STATUS[s]}"><b>${esc(r.name)}</b><span>${esc(t)}</span></button>`;
    }).join('');
    const p = shell({ kick: `Layer ${L.n} of 7 · ${esc(L.rate)}`, title: esc(L.name), lede: `<b>${esc(L.q)}</b> ${esc(L.lede)}`, strip, cls: 'layer' });
    p.vp.innerHTML = `${prev ? `<a class="pb ghost" href="#/layer/${prev.id}">‹ ${esc(prev.name)}</a>` : ''}${next ? `<a class="pb ghost" href="#/layer/${next.id}">${esc(next.name)} ›</a>` : ''}`;
    p.vd.innerHTML = `<canvas class="anim" role="img" aria-label="Animation: ${esc(L.name)}"></canvas>`;
    cleanups.push(window.Anim.run($('canvas', p.vd), L.anim));
    p.vs.addEventListener('click', (ev) => { const b = ev.target.closest('[data-r]'); if (b) nav(`#/route/${b.dataset.r}`, ev); });
  }

  function vRoute(id) {
    const R = routeById[id];
    if (!R) return vMissing();
    setCrumbs([['Framework', '#/'], [R.name, '']]);
    const bar = `<div class="lfill" aria-label="Layers this route builds">${A.layers.map((L) => {
      const [s, t] = R.fills[L.id];
      return `<a class="lf s-${s}" href="#/layer/${L.id}" title="${esc(L.name)} · ${STATUS[s]}: ${esc(t)}"><span>${L.n}</span></a>`;
    }).join('')}<span class="lfl">layers</span></div>`;
    const strip = R.methods.map((mid) => {
      const m = A.methods[mid];
      return `<button type="button" class="card" data-m="${mid}"><b>${esc(m.t)}</b><span class="yr">${m.year} · ${esc(m.by)}</span><span>${esc(m.lede.split('. ')[0].replace(/\.$/, ''))}.</span></button>`;
    }).join('');
    const p = shell({ kick: 'Route', title: `${esc(R.full)} <small>${esc(R.name)}</small>`, lede: esc(R.lede), extra: bar, strip });
    mount(R.dia, p, null, `How ${R.full} work`);
    p.vs.addEventListener('click', (ev) => { const b = ev.target.closest('[data-m]'); if (b) nav(`#/m/${b.dataset.m}`, ev); });
  }

  function vMethod(mid) {
    const m = A.methods[mid];
    if (!m) return vMissing();
    const R = routeById[m.route];
    setCrumbs([['Framework', '#/'], [R.name, `#/route/${R.id}`], [m.t, '']]);
    const links = `<div class="links">${m.links.map(([l, u]) => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(l)} ↗</a>`).join('')}</div>`;
    const strip = m.facts.map((f) => `<span class="fact">${esc(f)}</span>`).join('');
    const p = shell({ kick: `${esc(R.name)} · ${m.year} · ${esc(m.by)}`, title: `${esc(m.t)} <small>${esc(m.full)}</small>`, lede: esc(m.lede), extra: links, strip });
    mount(m.dia, p, (modid, ev) => nav(`#/m/${mid}/${modid}`, ev), `${m.t} module flow`);
  }

  function moduleSpec(mod) {
    const ins = mod.in || [], outs = mod.out || [], st = mod.steps || [];
    const rows = Math.max(ins.length, outs.length, 1);
    const mid = (rows - 1) / 2;
    const nodes = [], edges = [], steps = [];
    ins.forEach((t, i) => nodes.push({ id: `i${i}`, at: [0, i + (rows - ins.length) / 2], k: 'io', t }));
    st.forEach(([t], j) => nodes.push({ id: `s${j}`, at: [1 + j, mid], t, w: 160 }));
    outs.forEach((t, i) => nodes.push({ id: `o${i}`, at: [st.length + 1, i + (rows - outs.length) / 2], k: 'io', t }));
    ins.forEach((_, i) => edges.push([`i${i}`, 's0']));
    st.forEach((_, j) => { if (j) edges.push([`s${j - 1}`, `s${j}`]); });
    outs.forEach((_, i) => edges.push([`s${st.length - 1}`, `o${i}`]));
    st.forEach(([t, text], j) => {
      const on = [`s${j}`];
      if (j === 0) ins.forEach((_, i) => on.push(`i${i}`)); else on.push(`s${j - 1}`);
      if (j === st.length - 1) outs.forEach((_, i) => on.push(`o${i}`));
      steps.push({ t: `<b>${esc(t)}.</b> ${esc(text)}`, on });
    });
    return { grid: [st.length + 2, Math.max(rows, 1.6)], cw: 214, ch: 96, nodes, edges, steps };
  }

  function vModule(mid, modid) {
    const m = A.methods[mid];
    const mod = m && m.mods[modid];
    if (!mod) return vMissing();
    const R = routeById[m.route];
    const key = `${mid}/${modid}`;
    setCrumbs([['Framework', '#/'], [R.name, `#/route/${R.id}`], [m.t, `#/m/${mid}`], [mod.t, '']]);
    const keys = Object.keys(m.mods), i = keys.indexOf(modid);
    const code = (mod.code || []).map(([l, u]) => `<a class="chip link" href="${esc(u)}" target="_blank" rel="noopener">${esc(l)} ↗</a>`).join('');
    const strip = `<div class="grp"><span class="gl">Code</span>${code}</div><div class="grp" id="projs"><span class="gl">Projects</span><span class="muted">…</span></div>`;
    const p = shell({ kick: `${esc(m.t)} · module ${i + 1} of ${keys.length}`, title: esc(mod.t), lede: esc(mod.tip), strip, cls: 'module' });
    const c = mount(moduleSpec(mod), p, null, `${mod.t}: inside the module`);
    const nav2 = document.createElement('span');
    nav2.className = 'mnav';
    nav2.innerHTML = `${i > 0 ? `<a class="pb ghost" href="#/m/${mid}/${keys[i - 1]}" title="${esc(m.mods[keys[i - 1]].t)}">‹</a>` : ''}${i < keys.length - 1 ? `<a class="pb ghost" href="#/m/${mid}/${keys[i + 1]}" title="${esc(m.mods[keys[i + 1]].t)}">›</a>` : ''}`;
    p.vp.after(nav2);
    renderProjects($('#projs', view), key, `${m.t} · ${mod.t}`);
    return c;
  }

  async function renderProjects(host, key, label) {
    const mid = key.split('/')[0];
    if (!(await Api.health())) {
      host.innerHTML = '<span class="gl">Projects</span><span class="muted" title="python server/atlas_server.py">Run the local server to attach your own projects.</span>';
      return;
    }
    const list = await Api.listProjects(true).catch(() => []);
    const mine = list.filter((pr) => (pr.attach || []).some((k) => k === key || k === mid));
    host.innerHTML = `<span class="gl">Projects</span>${mine.map((pr) => `<a class="chip proj" href="#/p/${encodeURIComponent(pr.id)}?from=${encodeURIComponent(key)}"><b>${esc(pr.name)}</b><span>${pr.tasks.length} task${pr.tasks.length === 1 ? '' : 's'}</span></a>`).join('')}<button type="button" class="chip add">+ Add project</button>`;
    $('.add', host).addEventListener('click', async () => {
      const id = await window.Workspace.addProjectDialog(key, label);
      if (id) nav(`#/p/${encodeURIComponent(id)}?from=${encodeURIComponent(key)}`);
    });
  }

  async function vProjects() {
    setCrumbs([['Framework', '#/'], ['Projects', '']]);
    const p = shell({ kick: 'Workspace', title: 'Projects', lede: 'Your own code, data and experiments, attached to the modules they implement.', cls: 'plist' });
    p.vd.innerHTML = '<div class="cards"></div>';
    const host = $('.cards', p.vd);
    if (!(await Api.health())) {
      host.innerHTML = '<p class="muted">Projects need the local server: run <code>python server/atlas_server.py --open</code> and open <code>http://127.0.0.1:8765</code>.</p>';
      return;
    }
    const list = await Api.listProjects(true);
    host.innerHTML = list.map((pr) => `<a class="card" href="#/p/${encodeURIComponent(pr.id)}"><b>${esc(pr.name)}</b><span class="yr">${pr.runner === 'wsl' ? 'WSL' : 'this computer'} · ${pr.tasks.length} tasks</span><span>${esc(pr.description || pr.path)}</span><span class="tags">${(pr.attach || []).map((k) => moduleLabel(k)).filter(Boolean).map(esc).join(' · ')}</span></a>`).join('')
      + '<button type="button" class="card add"><b>+ Add project</b><span>Register a folder on this computer or in WSL.</span></button>';
    $('.add', host).addEventListener('click', async () => {
      const id = await window.Workspace.addProjectDialog(null, null);
      if (id) nav(`#/p/${encodeURIComponent(id)}`);
    });
  }

  async function vProject(pid, from) {
    const list = [['Framework', '#/']];
    if (from && moduleLabel(from)) {
      const [mid, modid] = from.split('/');
      const m = A.methods[mid];
      list.push([routeById[m.route].name, `#/route/${m.route}`], [m.t, `#/m/${mid}`]);
      if (modid && m.mods[modid]) list.push([m.mods[modid].t, `#/m/${mid}/${modid}`]);
    } else list.push(['Projects', '#/p']);
    list.push([pid, '']);
    setCrumbs(list);
    const token = renderToken;
    if (await Api.health()) {
      const pr = (await Api.listProjects(true).catch(() => [])).find((x) => x.id === pid);
      if (pr) list[list.length - 1][0] = pr.name;
    }
    if (token !== renderToken) return;
    setCrumbs(list);
    cleanups.push(window.Workspace.render(view, pid, { labelFor: moduleLabel }));
  }

  function vMissing() {
    setCrumbs([['Framework', '#/'], ['Not found', '']]);
    shell({ kick: 'Not found', title: 'Nothing here', lede: '<a href="#/">Back to the framework</a>' });
  }

  /* ---------- render ---------- */

  let renderToken = 0;
  function render() {
    renderToken++;
    for (const f of cleanups.splice(0)) { try { f(); } catch (e) { console.error(e); } }
    const dir = pendingDir;
    pendingDir = null;
    view.className = '';
    view.style.transformOrigin = '';
    const { parts, q } = parse();
    try {
      if (!parts.length) vFramework();
      else if (parts[0] === 'layer') vLayer(parts[1]);
      else if (parts[0] === 'route') vRoute(parts[1]);
      else if (parts[0] === 'm' && parts[2]) vModule(parts[1], parts[2]);
      else if (parts[0] === 'm') vMethod(parts[1]);
      else if (parts[0] === 'p' && parts[1]) vProject(parts[1], q.get('from'));
      else if (parts[0] === 'p') vProjects();
      else vMissing();
    } catch (e) {
      console.error(e);
      view.innerHTML = `<div class="v"><header class="vh"><h1>Something broke</h1><p class="lede">${esc(e.message)}</p></header></div>`;
    }
    document.title = `${(crumbs.lastElementChild && crumbs.lastElementChild.textContent) || 'Framework'} · Physical AI Atlas`;
    view.classList.add(dir === 'out' ? 'enter-out' : 'enter-in');
    view.addEventListener('animationend', () => view.classList.remove('enter-in', 'enter-out'), { once: true });
    $('#q').value = '';
    $('#hits').hidden = true;
  }

  /* ---------- keyboard ---------- */

  document.addEventListener('keydown', (ev) => {
    if (ev.target.closest('input, textarea, select, dialog')) return;
    if (ev.key === 'ArrowRight' && ctl) { ctl.next(); ev.preventDefault(); }
    else if (ev.key === 'ArrowLeft' && ctl) { ctl.prev(); ev.preventDefault(); }
    else if (ev.key === 'Escape') {
      if (ctl && ctl.step >= 0) ctl.reset();
      else { const h = parentHash(); if (h) nav(h, null, 'out'); }
    } else if (ev.key === '/') { $('#q').focus(); ev.preventDefault(); }
  });

  /* ---------- search ---------- */

  const index = [];
  A.layers.forEach((L) => index.push({ label: L.name, kind: `Layer ${L.n}`, hash: `#/layer/${L.id}`, text: `${L.name} ${L.q} ${L.lede}` }));
  A.routes.forEach((R) => index.push({ label: `${R.full} (${R.name})`, kind: 'Route', hash: `#/route/${R.id}`, text: `${R.name} ${R.full} ${R.lede}` }));
  for (const [mid, m] of Object.entries(A.methods)) {
    index.push({ label: m.t, kind: `Method · ${routeById[m.route].name}`, hash: `#/m/${mid}`, text: `${m.t} ${m.full} ${m.by} ${m.lede} ${m.facts.join(' ')}` });
    for (const [modid, mod] of Object.entries(m.mods)) {
      index.push({ label: mod.t, kind: `Module · ${m.t}`, hash: `#/m/${mid}/${modid}`, text: `${mod.t} ${mod.tip} ${(mod.steps || []).map((s) => s.join(' ')).join(' ')}` });
    }
  }
  index.forEach((e) => { e.lc = e.text.toLowerCase(); e.ll = e.label.toLowerCase(); });

  const q = $('#q'), hits = $('#hits');
  let sel = 0, results = [];
  function search() {
    const terms = q.value.toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) { hits.hidden = true; return; }
    results = index.map((e) => {
      if (!terms.every((t) => e.lc.includes(t) || e.ll.includes(t))) return null;
      return [e, terms.reduce((s, t) => s + (e.ll.includes(t) ? 3 : 0) + (e.ll.startsWith(t) ? 2 : 0), 0)];
    }).filter(Boolean).sort((a, b) => b[1] - a[1]).slice(0, 8).map((x) => x[0]);
    sel = 0;
    hits.innerHTML = results.length
      ? results.map((e, i) => `<a href="${e.hash}" class="hit${i === sel ? ' sel' : ''}" role="option"><b>${esc(e.label)}</b><span>${esc(e.kind)}</span></a>`).join('')
      : '<div class="hit muted">No matches</div>';
    hits.hidden = false;
  }
  q.addEventListener('input', search);
  q.addEventListener('keydown', (ev) => {
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      sel = (sel + (ev.key === 'ArrowDown' ? 1 : results.length - 1)) % Math.max(1, results.length);
      hits.querySelectorAll('.hit').forEach((h, i) => h.classList.toggle('sel', i === sel));
      ev.preventDefault();
    } else if (ev.key === 'Enter' && results[sel]) { nav(results[sel].hash); q.blur(); }
    else if (ev.key === 'Escape') { q.value = ''; hits.hidden = true; q.blur(); }
  });
  q.addEventListener('blur', () => setTimeout(() => { hits.hidden = true; }, 150));
  q.addEventListener('focus', search);

  window.addEventListener('hashchange', render);
  Api.health().then(() => document.body.classList.toggle('local', !!Api.ok));
  render();
})();
