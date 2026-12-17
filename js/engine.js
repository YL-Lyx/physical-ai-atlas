/* Diagram engine: SVG flow diagrams with animated data flow and step-by-step walkthroughs. */
(function () {
  const NS = 'http://www.w3.org/2000/svg';
  const NORMAL = { r: [1, 0], l: [-1, 0], t: [0, -1], b: [0, 1] };
  let uid = 0;

  function el(tag, attrs, parent) {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs || {}) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }

  function wrap(text, maxChars) {
    const words = String(text).split(/\s+/);
    const lines = [];
    let line = '';
    for (const w of words) {
      if (line && (line + ' ' + w).length > maxChars) { lines.push(line); line = w; } else { line = line ? line + ' ' + w : w; }
    }
    if (line) lines.push(line);
    return lines;
  }

  // f shifts the port along the side, as a fraction of the side's length (-0.5 … 0.5).
  function side(b, s, f) {
    f = f || 0;
    if (s === 'r') return [b.x + b.w / 2, b.y + f * b.h];
    if (s === 'l') return [b.x - b.w / 2, b.y + f * b.h];
    if (s === 't') return [b.x + f * b.w, b.y - b.h / 2];
    return [b.x + f * b.w, b.y + b.h / 2];
  }

  function edgePath(a, b, ports, shift) {
    let sa, sb;
    if (ports) { sa = ports[0]; sb = ports[1]; } else {
      const dx = b.x - a.x, dy = b.y - a.y;
      if (Math.abs(dx) * 0.75 >= Math.abs(dy)) { sa = dx > 0 ? 'r' : 'l'; sb = dx > 0 ? 'l' : 'r'; }
      else { sa = dy > 0 ? 'b' : 't'; sb = dy > 0 ? 't' : 'b'; }
    }
    const p1 = side(a, sa, shift && shift[0]), p2 = side(b, sb, shift && shift[1]);
    const d = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
    const off = sa === sb ? 46 : Math.max(26, Math.min(110, d * 0.4));
    const c1 = [p1[0] + NORMAL[sa][0] * off, p1[1] + NORMAL[sa][1] * off];
    const c2 = [p2[0] + NORMAL[sb][0] * off, p2[1] + NORMAL[sb][1] * off];
    const f = (p) => p[0].toFixed(1) + ',' + p[1].toFixed(1);
    return `M${f(p1)} C${f(c1)} ${f(c2)} ${f(p2)}`;
  }

  function nodeText(g, n, box) {
    g.querySelectorAll('text').forEach((t) => t.remove());
    const lab = wrap(n.t, Math.max(8, Math.floor((box.w - 18) / 7.9)));
    const sub = n.s ? wrap(n.s, Math.max(8, Math.floor((box.w - 18) / 6.5))) : [];
    const lh = 17, sh = 15;
    const total = lab.length * lh + sub.length * sh + (sub.length ? 2 : 0);
    let y = box.y - total / 2 + 12;
    for (const l of lab) { el('text', { x: box.x, y, class: 'lbl' }, g).textContent = l; y += lh; }
    y += sub.length ? 2 : 0;
    for (const l of sub) { el('text', { x: box.x, y: y - 1, class: 'sub' }, g).textContent = l; y += sh; }
    return total;
  }

  function diagram(host, spec, opt) {
    opt = opt || {};
    const id = ++uid;
    const [cols, rows] = spec.grid;
    const CW = spec.cw || 224, CH = spec.ch || 118;
    const W = cols * CW, H = rows * CH, pad = 64;
    const svg = el('svg', { viewBox: `${-pad} ${-pad} ${W + 2 * pad} ${H + 2 * pad}`, class: 'dia', role: 'img', 'aria-label': opt.label || 'Diagram' });
    const defs = el('defs', {}, svg);
    for (const [name, cls] of [['m', 'ah'], ['h', 'ah hot'], ['r', 'ah red']]) {
      const m = el('marker', { id: `a${name}${id}`, viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto-start-reverse' }, defs);
      el('path', { d: 'M0 0L10 5L0 10z', class: cls }, m);
    }
    const gEdges = el('g', { class: 'edges' }, svg);
    const gParts = el('g', { class: 'parts' }, svg);
    const gNodes = el('g', { class: 'nodes' }, svg);
    host.appendChild(svg);

    const boxes = {}, nodeEls = {};
    for (const n of spec.nodes) {
      const box = { x: (n.at[0] + 0.5) * CW, y: (n.at[1] + 0.5) * CH, w: n.w || spec.nw || 158, h: n.h || 0 };
      const g = el('g', { class: `n k-${n.k || 'mod'}${n.go ? ' go' : ''}`, 'data-id': n.id }, gNodes);
      const rect = el('rect', {}, g);
      const total = nodeText(g, n, box);
      box.h = Math.max(box.h || (n.s ? 62 : 46), total + 20);
      rect.setAttribute('x', box.x - box.w / 2);
      rect.setAttribute('y', box.y - box.h / 2);
      rect.setAttribute('width', box.w);
      rect.setAttribute('height', box.h);
      rect.setAttribute('rx', n.k === 'io' ? 16 : 6);
      if (n.go) {
        const x2 = box.x + box.w / 2, y1 = box.y - box.h / 2;
        el('path', { d: `M${x2 - 13} ${y1 + 5}h8v8`, class: 'mark' }, g);
        g.setAttribute('tabindex', '0');
        g.setAttribute('role', 'link');
        g.setAttribute('aria-label', n.t);
        const go = (ev) => opt.onGo && opt.onGo(n.go, ev, n);
        g.addEventListener('click', go);
        g.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') go(ev); });
      }
      boxes[n.id] = box;
      nodeEls[n.id] = g;
    }

    const edges = (spec.edges || []).map((e, i) => {
      const [a, b, label, style, ports, shift] = e;
      if (!boxes[a] || !boxes[b]) throw new Error(`Edge ${a}>${b}: unknown node`);
      const g = el('g', { class: `e${style ? ' ' + style : ''}`, 'data-key': `${a}>${b}` }, gEdges);
      const path = el('path', { d: edgePath(boxes[a], boxes[b], ports, shift),'marker-end': `url(#a${style === 'red' ? 'r' : 'm'}${id})` }, g);
      const len = path.getTotalLength();
      if (label) {
        const p = path.getPointAtLength(len / 2);
        el('text', { x: p.x, y: p.y - 6, class: 'elab' }, g).textContent = label;
      }
      const dots = [0, 1].map(() => el('circle', { r: 3.2, class: 'dot' }, gParts));
      return { a, b, key: `${a}>${b}`, g, path, len, dots, style, i };
    });

    // Animated particles along the edges.
    let active = null; // null: ambient flow on every edge; Set: only these edges
    let raf = 0;
    const t0 = performance.now();
    function frame(now) {
      const t = (now - t0) / 1000;
      for (const e of edges) {
        const on = active ? active.has(e.i) : true;
        const speed = active ? 120 : 46;
        e.dots.forEach((d, k) => {
          if (!on || (!active && k > 0)) { d.style.display = 'none'; return; }
          const s = ((t * speed + k * e.len / 2 + e.i * 37) % e.len);
          const p = e.path.getPointAtLength(s);
          d.style.display = '';
          d.setAttribute('cx', p.x); d.setAttribute('cy', p.y);
          d.setAttribute('class', active ? 'dot hot' : 'dot');
        });
      }
      raf = requestAnimationFrame(frame);
    }
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) raf = requestAnimationFrame(frame);

    // Walkthrough.
    const steps = spec.steps || [];
    let idx = -1, timer = 0, playing = false;
    const co = opt.callout, player = opt.player;

    function highlight(on, flowKeys) {
      const onSet = new Set(on || []);
      for (const nid in nodeEls) {
        nodeEls[nid].classList.toggle('hot', onSet.has(nid));
        nodeEls[nid].classList.toggle('dim', on != null && !onSet.has(nid));
      }
      const keys = new Set(flowKeys || []);
      active = on == null ? null : new Set(edges.filter((e) => keys.has(e.key)).map((e) => e.i));
      for (const e of edges) {
        const hot = keys.has(e.key);
        e.g.classList.toggle('hot', hot);
        e.g.classList.toggle('dim', on != null && !hot);
        e.path.setAttribute('marker-end', `url(#a${e.style === 'red' ? 'r' : hot ? 'h' : 'm'}${id})`);
      }
    }

    function placeCallout(st) {
      if (!co) return;
      co.innerHTML = `<div class="co-t">${st.t}</div><div class="co-n"><button type="button" data-a="prev" aria-label="Previous step">‹</button><span>${idx + 1} / ${steps.length}</span><button type="button" data-a="next" aria-label="Next step">›</button></div>`;
      co.hidden = false;
      const hostR = co.offsetParent ? co.offsetParent.getBoundingClientRect() : host.getBoundingClientRect();
      let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
      for (const nid of st.on || []) {
        const rr = nodeEls[nid] && nodeEls[nid].getBoundingClientRect();
        if (!rr) continue;
        l = Math.min(l, rr.left); t = Math.min(t, rr.top); r = Math.max(r, rr.right); b = Math.max(b, rr.bottom);
      }
      if (l === Infinity) { const sr = svg.getBoundingClientRect(); l = sr.left; r = sr.right; t = sr.top; b = sr.top; }
      const cw = co.offsetWidth, ch = co.offsetHeight;
      let x = (l + r) / 2 - hostR.left - cw / 2;
      x = Math.max(12, Math.min(hostR.width - cw - 12, x));
      let y = b - hostR.top + 14;
      if (y + ch > hostR.height - 12) y = t - hostR.top - ch - 14;
      if (y < 12) y = Math.max(12, hostR.height - ch - 12);
      co.style.left = x + 'px';
      co.style.top = y + 'px';
    }

    function renderPlayer() {
      if (!player || !steps.length) return;
      const dots = steps.map((_, i) => `<button type="button" class="pd${i === idx ? ' on' : ''}" data-i="${i}" aria-label="Step ${i + 1}"></button>`).join('');
      player.innerHTML = `<button type="button" class="pb" data-a="play">${playing ? 'Pause' : idx < 0 ? '▶ Walk through' : '▶ Play'}</button><span class="pds">${dots}</span>${idx >= 0 ? '<button type="button" class="pb ghost" data-a="stop" aria-label="Show all">✕</button>' : ''}`;
    }

    function setStep(i) {
      clearTimeout(timer);
      idx = i;
      const st = steps[i];
      if (!st) {
        idx = -1; playing = false;
        highlight(null);
        if (co) co.hidden = true;
      } else {
        const on = st.on || [];
        const flow = st.f || edges.filter((e) => on.includes(e.a) && on.includes(e.b)).map((e) => e.key);
        highlight(on, flow);
        placeCallout(st);
        if (playing) {
          const ms = Math.min(11000, 2600 + st.t.replace(/<[^>]+>/g, '').length * 52);
          timer = setTimeout(() => { if (idx < steps.length - 1) setStep(idx + 1); else { playing = false; renderPlayer(); } }, ms);
        }
      }
      renderPlayer();
      if (opt.onStep) opt.onStep(idx);
    }

    function onPlayerClick(ev) {
      const b = ev.target.closest('button');
      if (!b) return;
      if (b.dataset.i) { playing = false; setStep(+b.dataset.i); }
      else if (b.dataset.a === 'play') { if (playing) { playing = false; clearTimeout(timer); renderPlayer(); } else { playing = true; setStep(idx < 0 || idx >= steps.length - 1 ? 0 : idx + 1); } }
      else if (b.dataset.a === 'stop') setStep(-1);
    }
    function onCalloutClick(ev) {
      const b = ev.target.closest('button');
      if (!b) return;
      playing = false;
      if (b.dataset.a === 'next') { if (idx < steps.length - 1) setStep(idx + 1); else setStep(-1); }
      if (b.dataset.a === 'prev' && idx > 0) setStep(idx - 1);
    }
    if (player) player.addEventListener('click', onPlayerClick);
    if (co) co.addEventListener('click', onCalloutClick);
    const onResize = () => { if (idx >= 0) placeCallout(steps[idx]); };
    window.addEventListener('resize', onResize);
    renderPlayer();

    return {
      svg, boxes, nodes: nodeEls, edges,
      get step() { return idx; },
      setStep: (i) => { playing = false; setStep(i); },
      next: () => { playing = false; if (idx < steps.length - 1) setStep(idx + 1); },
      prev: () => { playing = false; if (idx > 0) setStep(idx - 1); },
      reset: () => setStep(-1),
      highlight,
      setSub(nid, text) {
        const n = spec.nodes.find((x) => x.id === nid);
        if (!n) return;
        nodeText(nodeEls[nid], Object.assign({}, n, { s: text == null ? n.s : text }), boxes[nid]);
      },
      destroy() {
        cancelAnimationFrame(raf);
        clearTimeout(timer);
        window.removeEventListener('resize', onResize);
        if (player) player.removeEventListener('click', onPlayerClick);
        if (co) { co.removeEventListener('click', onCalloutClick); co.hidden = true; }
        svg.remove();
      },
    };
  }

  window.Engine = { diagram };
})();
