/* Principle animations: one canvas animation per layer of the loop. Drawn in a 900 × 420 frame. */
(function () {
  const W = 900, H = 420;

  // Resolve the theme colours (they use light-dark(), which canvas cannot parse) through a probe element.
  function colors() {
    const probe = document.createElement('span');
    probe.style.display = 'none';
    document.body.appendChild(probe);
    const v = (n) => { probe.style.color = `var(${n})`; return getComputedStyle(probe).color; };
    const c = { ink: v('--ink'), muted: v('--muted'), panel: v('--panel'), soft: v('--soft'), line: v('--line'), red: v('--red'), bg: v('--bg') };
    probe.remove();
    return c;
  }

  function rng(seed) {
    let s = seed >>> 0;
    return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  }
  function gauss(r) { return Math.sqrt(-2 * Math.log(r() + 1e-9)) * Math.cos(2 * Math.PI * r()); }
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const ease = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
  const lerp = (a, b, t) => a + (b - a) * t;

  function kit(ctx, C) {
    return {
      text(s, x, y, o = {}) {
        ctx.font = `${o.w || 400} ${o.size || 14}px Inter, system-ui, sans-serif`;
        ctx.fillStyle = o.color || C.ink;
        ctx.textAlign = o.align || 'left';
        ctx.textBaseline = 'middle';
        ctx.globalAlpha = o.alpha == null ? 1 : o.alpha;
        ctx.fillText(s, x, y);
        ctx.globalAlpha = 1;
      },
      box(x, y, w, h, o = {}) {
        ctx.beginPath();
        ctx.roundRect(x, y, w, h, o.r == null ? 6 : o.r);
        if (o.fill) { ctx.fillStyle = o.fill; ctx.fill(); }
        if (o.stroke) { ctx.strokeStyle = o.stroke; ctx.lineWidth = o.lw || 1.3; ctx.setLineDash(o.dash || []); ctx.stroke(); ctx.setLineDash([]); }
      },
      arrow(x1, y1, x2, y2, o = {}) {
        ctx.strokeStyle = ctx.fillStyle = o.color || C.line;
        ctx.lineWidth = o.lw || 1.5;
        ctx.setLineDash(o.dash || []);
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
        ctx.setLineDash([]);
        const a = Math.atan2(y2 - y1, x2 - x1);
        ctx.beginPath(); ctx.moveTo(x2, y2);
        ctx.lineTo(x2 - 9 * Math.cos(a - 0.4), y2 - 9 * Math.sin(a - 0.4));
        ctx.lineTo(x2 - 9 * Math.cos(a + 0.4), y2 - 9 * Math.sin(a + 0.4));
        ctx.closePath(); ctx.fill();
      },
      dot(x, y, r, color) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill(); },
      ring(x, y, r, color, lw = 1.2, dash) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.strokeStyle = color; ctx.lineWidth = lw; ctx.setLineDash(dash || []); ctx.stroke(); ctx.setLineDash([]); },
      star(x, y, r, color) {
        ctx.beginPath();
        for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r; ctx.lineTo(x + rr * Math.cos(a), y + rr * Math.sin(a)); }
        ctx.closePath(); ctx.fillStyle = color; ctx.fill();
      },
      poly(pts, color, lw = 1.5, dash, alpha = 1) {
        ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
        ctx.strokeStyle = color; ctx.lineWidth = lw; ctx.setLineDash(dash || []); ctx.globalAlpha = alpha; ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
      },
    };
  }

  // A tiny top-down scene used by several animations: table, red block, bowl.
  function scene(k, C, x, y, s, blockPos) {
    k.box(x, y, 160 * s, 110 * s, { fill: C.panel, r: 8 * s });
    k.ring(x + 112 * s, y + 55 * s, 22 * s, C.ink, 3 * s);
    const bx = blockPos ? blockPos[0] : 40, by = blockPos ? blockPos[1] : 70;
    k.box(x + (bx - 10) * s, y + (by - 10) * s, 20 * s, 20 * s, { fill: C.red, r: 3 * s });
  }

  const A = {};

  A.goal = (ctx, t, C, k) => {
    const T = t % 9, p = ease((T - 0.8) / 5);
    const bx = lerp(40, 112, p), by = lerp(78, 55, p);
    k.text('The same scene, three ways to say what “done” means', 450, 28, { size: 15, w: 600, align: 'center' });
    scene(k, C, 330, 120, 1.5, [bx, by]);
    k.text('the robot moves the block', 450, 305, { size: 13, color: C.muted, align: 'center' });
    // Instruction
    k.box(30, 80, 250, 110, { stroke: C.line });
    k.text('Instruction', 46, 102, { w: 600 });
    k.text('“put the red block in the bowl”', 46, 132, { size: 13 });
    k.text(p >= 1 ? 'a language model judges: done ✓' : 'a language model judges: not yet', 46, 164, { size: 13, color: p >= 1 ? C.red : C.muted });
    // Goal image
    k.box(30, 220, 250, 160, { stroke: C.line });
    k.text('Goal image', 46, 242, { w: 600 });
    scene(k, C, 46, 258, 0.62, [112, 55]);
    const dist = 1 - p;
    k.text('embedding distance', 160, 272, { size: 12, color: C.muted });
    k.box(160, 288, 104, 10, { fill: C.soft, r: 3 });
    k.box(160, 288, Math.max(2, 104 * dist), 10, { fill: C.ink, r: 3 });
    k.text(dist.toFixed(2), 160, 316, { size: 13 });
    // Reward
    k.box(620, 80, 250, 300, { stroke: C.line });
    k.text('Reward function', 636, 102, { w: 600 });
    k.text('r = −distance(block, bowl)', 636, 128, { size: 13 });
    const px = 640, py = 350, pw = 210, ph = 190;
    k.poly([[px, py - ph], [px, py], [px + pw, py]], C.line, 1);
    const pts = [];
    for (let i = 0; i <= 60; i++) { const q = ease((i / 60) * Math.min(1, (T - 0.8) / 5)); pts.push([px + (i / 60) * pw * Math.min(1, Math.max(0, (T - 0.8) / 5)), py - 20 - (ph - 40) * q]); }
    if (T > 0.8) k.poly(pts, C.red, 2);
    k.text('time →', px + pw, py + 16, { size: 12, color: C.muted, align: 'right' });
    k.text('The choice decides what the evaluation layer can compute.', 450, 400, { size: 13, color: C.muted, align: 'center' });
  };

  A.reasoning = (ctx, t, C, k) => {
    const T = t % 13;
    const root = [450, 60];
    k.box(340, 38, 220, 44, { fill: C.bg, stroke: C.ink });
    k.text('Tidy the table', 450, 60, { w: 600, align: 'center' });
    const kids = ['Pick up the cup', 'Put it in the sink', 'Wipe the table'];
    const kx = [190, 450, 710];
    const active = T < 3.5 ? -1 : Math.min(2, Math.floor((T - 3.5) / 3));
    kids.forEach((s, i) => {
      const a = clamp((T - 0.6 - i * 0.7) / 0.5, 0, 1);
      if (a <= 0) return;
      ctx.globalAlpha = a;
      k.arrow(root[0], 82, kx[i], 142, { color: C.line });
      k.box(kx[i] - 100, 146, 200, 42, { fill: i === active ? C.bg : C.soft, stroke: i === active ? C.red : null, lw: 2 });
      k.text(s, kx[i], 167, { align: 'center', w: i === active ? 600 : 400 });
      ctx.globalAlpha = 1;
    });
    if (active >= 0) {
      const skills = [['move to cup', 'grasp', 'lift'], ['move over sink', 'lower', 'release'], ['grasp sponge', 'wipe', 'put back']][active];
      const local = (T - 3.5) % 3;
      skills.forEach((s, j) => {
        const a = clamp((local - j * 0.6) / 0.3, 0, 1);
        const x = kx[active] - 150 + j * 100;
        ctx.globalAlpha = a;
        k.arrow(kx[active], 188, x + 50, 232, { color: C.line, lw: 1 });
        k.box(x + 4, 236, 92, 32, { stroke: C.line });
        k.text(s, x + 50, 252, { size: 12, align: 'center' });
        ctx.globalAlpha = 1;
      });
    }
    // Two clocks
    const y1 = 318, y2 = 362, x0 = 120, x1 = 840;
    k.text('high level', 30, y1, { size: 12, color: C.muted });
    k.text('low level', 30, y2, { size: 12, color: C.muted });
    k.poly([[x0, y1], [x1, y1]], C.line, 1);
    k.poly([[x0, y2], [x1, y2]], C.line, 1);
    const span = 4;
    for (let s = Math.ceil(t - span); s <= t; s += 1) {
      const x = x0 + (s - (t - span)) / span * (x1 - x0);
      k.dot(x, y1, 5, C.red);
    }
    for (let s = Math.ceil((t - span) * 50) / 50; s <= t; s += 0.02) {
      const x = x0 + (s - (t - span)) / span * (x1 - x0);
      k.poly([[x, y2 - 6], [x, y2 + 6]], C.ink, 1, null, 0.6);
    }
    k.text('≈1 decision per second', x1, y1 - 18, { size: 12, align: 'right', color: C.red });
    k.text('≈50 actions per second', x1, y2 + 22, { size: 12, align: 'right' });
  };

  A.world = (ctx, t, C, k) => {
    const T = t % 11;
    k.box(40, 50, 820, 300, { stroke: C.line, dash: [4, 4] });
    k.text('latent space (two of its many dimensions)', 56, 70, { size: 12, color: C.muted });
    const N = 8;
    const truth = [], pred = [];
    for (let i = 0; i <= N; i++) {
      const x = 110 + i * 88, y = 220 + 70 * Math.sin(i * 0.6);
      truth.push([x, y]);
      const e = 2.4 * Math.pow(i, 1.6);
      pred.push([x + e * 0.3, y - e]);
    }
    const shown = clamp(Math.floor(T / 0.7), 0, N);
    k.dot(truth[0][0], truth[0][1], 7, C.ink);
    k.text('z now (encoded)', truth[0][0] - 10, truth[0][1] + 28, { size: 12 });
    for (let i = 1; i <= shown; i++) {
      const a = pred[i - 1], b = pred[i];
      k.poly([a, b], C.red, 2, [5, 4]);
      k.ring(b[0], b[1], 4 + 2.6 * i, C.red, 1, [2, 3]);
      k.dot(b[0], b[1], 4.5, C.red);
      k.text(`a${String.fromCharCode(8320 + i - 1)}`, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - 16, { size: 12, color: C.muted, align: 'center' });
    }
    if (shown > 0) k.text(`imagined: ${shown} step${shown > 1 ? 's' : ''} ahead`, pred[shown][0], pred[shown][1] - 30, { size: 12, color: C.red, align: 'center' });
    const reveal = clamp((T - 6.4) / 2.4, 0, 1);
    if (reveal > 0) {
      const m = Math.max(1, Math.round(reveal * N));
      k.poly(truth.slice(0, m + 1), C.ink, 2);
      for (let i = 1; i <= m; i++) {
        k.dot(truth[i][0], truth[i][1], 3.5, C.ink);
        k.poly([truth[i], pred[i]], C.muted, 1, [2, 3]);
      }
      if (reveal >= 1) k.text('what really happened', truth[N][0], truth[N][1] + 26, { size: 12, align: 'center' });
    }
    k.text('(z, a) → z′ applied again and again. The error grows with the horizon, so planners replan often.', 450, 384, { size: 13, color: C.muted, align: 'center' });
  };

  A.eval = (ctx, t, C, k) => {
    const T = t % 9;
    const goal = [700, 150], cur = [160, 290];
    for (let r = 300; r > 0; r -= 40) {
      ctx.beginPath(); ctx.arc(goal[0], goal[1], r, 0, Math.PI * 2);
      ctx.fillStyle = C.red; ctx.globalAlpha = 0.035; ctx.fill(); ctx.globalAlpha = 1;
      k.ring(goal[0], goal[1], r, C.line, 0.6, [2, 5]);
    }
    k.star(goal[0], goal[1], 13, C.red);
    k.text('goal', goal[0] + 18, goal[1] - 2, { size: 13, color: C.red });
    k.dot(cur[0], cur[1], 7, C.ink);
    k.text('now', cur[0] - 14, cur[1] + 22, { size: 13 });
    const r = rng(7), cands = [];
    for (let i = 0; i < 10; i++) cands.push([430 + (r() - 0.3) * 420, 210 + (r() - 0.5) * 260]);
    const d = cands.map((c) => Math.hypot(c[0] - goal[0], c[1] - goal[1]));
    const best = d.indexOf(Math.min(...d));
    cands.forEach((c, i) => {
      const a = clamp((T - 0.3 - i * 0.25) / 0.3, 0, 1);
      if (a <= 0) return;
      ctx.globalAlpha = a;
      const isBest = i === best && T > 5;
      ctx.beginPath(); ctx.moveTo(cur[0], cur[1]);
      ctx.quadraticCurveTo((cur[0] + c[0]) / 2, Math.min(cur[1], c[1]) - 60, c[0], c[1]);
      ctx.strokeStyle = isBest ? C.red : C.line; ctx.lineWidth = isBest ? 3 : 1.2; ctx.setLineDash(isBest ? [] : [4, 4]); ctx.stroke(); ctx.setLineDash([]);
      k.dot(c[0], c[1], isBest ? 6 : 4, isBest ? C.red : C.ink);
      if (T > 3.2) k.text((d[i] / 100).toFixed(1), c[0] + 9, c[1] - 10, { size: 12, color: isBest ? C.red : C.muted });
      ctx.globalAlpha = 1;
    });
    k.text(T < 3.2 ? 'the world model predicts where each candidate leads' : T < 5 ? 'evaluation gives each predicted future a cost' : 'lowest cost wins; its first action is executed', 450, 30, { size: 15, w: 600, align: 'center' });
    k.text('Cost here is distance to the goal. It could be a learned reward, a value, or distance between embeddings.', 450, 396, { size: 13, color: C.muted, align: 'center' });
  };

  // Precomputed cross-entropy method runs for the action animation.
  const CEM = (() => {
    const start = [60, 320], goal = [380, 120], steps = 5, n = 22, elite = 4;
    let mu = Array.from({ length: steps }, () => [55, 0]), sd = 38;
    const its = [];
    const r = rng(3);
    for (let it = 0; it < 4; it++) {
      const samples = [];
      for (let s = 0; s < n; s++) {
        const acts = mu.map((m) => [m[0] + gauss(r) * sd, m[1] + gauss(r) * sd]);
        const pts = [start.slice()];
        acts.forEach((a) => { const p = pts[pts.length - 1]; pts.push([p[0] + a[0], p[1] + a[1]]); });
        const end = pts[pts.length - 1];
        samples.push({ acts, pts, cost: Math.hypot(end[0] - goal[0], end[1] - goal[1]) });
      }
      samples.sort((a, b) => a.cost - b.cost);
      its.push(samples);
      const el = samples.slice(0, elite);
      mu = mu.map((_, j) => [el.reduce((s, e) => s + e.acts[j][0], 0) / elite, el.reduce((s, e) => s + e.acts[j][1], 0) / elite]);
      sd = Math.max(6, sd * 0.55);
    }
    return { start, goal, its };
  })();

  A.action = (ctx, t, C, k) => {
    const T = t % 10.5;
    k.text('Mode 2 · search with the world model', 225, 30, { size: 15, w: 600, align: 'center' });
    k.text('Mode 1 · a trained policy', 675, 30, { size: 15, w: 600, align: 'center' });
    k.poly([[450, 50], [450, 390]], C.line, 1, [3, 4]);
    k.star(CEM.goal[0], CEM.goal[1], 12, C.red);
    k.dot(CEM.start[0], CEM.start[1], 6, C.ink);
    const it = clamp(Math.floor(T / 2), 0, 3);
    const s = CEM.its[it];
    const reveal = clamp((T - it * 2) / 0.8, 0, 1);
    s.forEach((smp, i) => {
      if (i / s.length > reveal) return;
      k.poly(smp.pts, i < 4 && T - it * 2 > 1 ? C.red : C.line, i < 4 && T - it * 2 > 1 ? 2 : 1, null, i < 4 ? 1 : 0.7);
    });
    k.text(`round ${it + 1} of 4 · ${s.length} imagined rollouts · keep the best 4`, 225, 360, { size: 12, color: C.muted, align: 'center' });
    k.text(`${(it + 1) * s.length} world-model rollouts so far`, 225, 380, { size: 12, color: C.red, align: 'center' });
    // Mode 1
    const st = [500, 320], gl = [830, 120];
    k.star(gl[0], gl[1], 12, C.red);
    k.dot(st[0], st[1], 6, C.ink);
    k.box(600, 190, 110, 46, { fill: C.bg, stroke: C.ink });
    k.text('policy π(z)', 655, 213, { align: 'center', w: 600 });
    if (T % 3.5 > 0.4) {
      const pts = [st];
      for (let i = 1; i <= 5; i++) pts.push([lerp(st[0], gl[0] - 20, i / 5), lerp(st[1], gl[1] + 18, i / 5) + 18 * Math.sin(i * 1.3)]);
      k.poly(pts, C.ink, 2.5);
    }
    k.text('one forward pass, a few milliseconds', 675, 360, { size: 12, color: C.muted, align: 'center' });
    k.text('fast, but only as good as its training data', 675, 380, { size: 12, color: C.muted, align: 'center' });
  };

  A.perception = (ctx, t, C, k) => {
    const T = t % 10;
    const gx = 50, gy = 110, cs = 14, G = 12;
    const colorAt = (i, j) => {
      if (j < 3) return C.soft;
      if (i >= 2 && i <= 4 && j >= 6 && j <= 8) return C.red;
      const dx = i - 8, dy = j - 7;
      const d = Math.hypot(dx, dy);
      if (d > 1.6 && d < 3) return C.ink;
      return C.panel;
    };
    k.text('Camera image', gx, gy - 24, { w: 600 });
    k.text('224 × 224 × 3 = 150,528 numbers', gx, gy - 6, { size: 12, color: C.muted });
    const split = ease((T - 1.6) / 1.4);
    for (let i = 0; i < G; i++) for (let j = 0; j < G; j++) {
      const pi = Math.floor(i / 4), pj = Math.floor(j / 4);
      const ox = split * (pi * 8), oy = split * (pj * 8);
      ctx.fillStyle = colorAt(i, j);
      ctx.fillRect(gx + i * cs + ox, gy + j * cs + oy, cs - 1, cs - 1);
    }
    // Tokens flying into the encoder
    const fly = clamp((T - 3.2) / 1.6, 0, 1);
    const ex = 390, ey = 120;
    ctx.beginPath(); ctx.moveTo(ex, ey); ctx.lineTo(ex + 140, ey + 60); ctx.lineTo(ex + 140, ey + 140); ctx.lineTo(ex, ey + 200); ctx.closePath();
    ctx.fillStyle = C.bg; ctx.fill(); ctx.strokeStyle = C.ink; ctx.lineWidth = 1.4; ctx.stroke();
    k.text('Encoder', ex + 62, ey + 92, { w: 600, align: 'center' });
    k.text('CNN or ViT', ex + 62, ey + 112, { size: 12, color: C.muted, align: 'center' });
    for (let p = 0; p < 9; p++) {
      const pi = p % 3, pj = Math.floor(p / 3);
      const sx = gx + pi * (4 * cs + 8) + 2 * cs, sy = gy + pj * (4 * cs + 8) + 2 * cs;
      const tx = 330, ty = 130 + p * 20;
      const q = ease(fly * 1.3 - p * 0.035);
      if (fly > 0 && q < 1) {
        k.box(lerp(sx, tx, q) - 7, lerp(sy, ty, q) - 7, 14, 14, { fill: colorAt(pi * 4 + 2, pj * 4 + 2), stroke: C.line, lw: 0.8, r: 2 });
      } else if (q >= 1 && T < 6) {
        k.box(tx - 7, ty - 7, 14, 14, { fill: colorAt(pi * 4 + 2, pj * 4 + 2), stroke: C.line, lw: 0.8, r: 2 });
      }
    }
    if (fly > 0) k.text('patches → tokens', 330, 330, { size: 12, color: C.muted, align: 'center' });
    // z vector
    const zs = clamp((T - 5) / 1, 0, 1);
    const r = rng(11);
    const zx = 580, zy = 140;
    if (zs > 0) {
      k.text('State z', zx, zy - 30, { w: 600 });
      k.text('384 numbers', zx, zy - 12, { size: 12, color: C.muted });
      for (let i = 0; i < 16; i++) {
        const h = (r() - 0.5) * 80 * zs;
        ctx.fillStyle = C.red; ctx.fillRect(zx + i * 9, zy + 60 - Math.max(0, h), 6, Math.abs(h));
      }
      k.poly([[zx - 4, zy + 60], [zx + 148, zy + 60]], C.line, 1);
      k.arrow(ex + 142, ey + 100, zx - 10, zy + 60, { color: C.ink });
    }
    // Memory and consumers
    if (T > 6.5) {
      const m = clamp((T - 6.5) / 0.8, 0, 1);
      ctx.globalAlpha = m;
      for (let g = 1; g <= 3; g++) {
        const rr = rng(11 + g);
        for (let i = 0; i < 16; i++) { const h = (rr() - 0.5) * 30; ctx.fillStyle = C.line; ctx.fillRect(zx + i * 9, zy + 140 + g * 26 - Math.max(0, h) / 3, 6, Math.abs(h) / 3 + 1); }
      }
      k.text('memory: z(t−1), z(t−2), …', zx, zy + 132, { size: 12, color: C.muted });
      k.arrow(zx + 154, zy + 50, 790, 120, { color: C.line });
      k.arrow(zx + 154, zy + 70, 790, 230, { color: C.line });
      k.box(790, 100, 96, 40, { stroke: C.ink });
      k.text('policy', 838, 120, { align: 'center' });
      k.box(790, 210, 96, 40, { stroke: C.ink });
      k.text('world model', 838, 230, { align: 'center', size: 13 });
      ctx.globalAlpha = 1;
    }
    k.text('Perception keeps what matters for acting and drops the rest.', 450, 400, { size: 13, color: C.muted, align: 'center' });
  };

  A.control = (ctx, t, C, k) => {
    const x0 = 80, x1 = 840, yc = 200, span = 3;
    const f = (s) => 60 * Math.sin(s * 1.3) + 40 * Math.sin(s * 0.37 + 1);
    const wp = (s) => f(Math.floor(s * 10) / 10);
    const target = (s) => { const a = Math.floor(s * 10) / 10; return lerp(f(a), f(a + 0.1), (s - a) * 10); };
    const X = (s) => x0 + (s - (t - span)) / span * (x1 - x0);
    k.text('joint angle', 30, 60, { size: 12, color: C.muted });
    k.poly([[x0, 60], [x0, 340], [x1, 340]], C.line, 1);
    const tgt = [], act = [];
    for (let s = t - span; s <= t; s += 0.01) {
      tgt.push([X(s), yc - target(s)]);
      act.push([X(s), yc - (target(s - 0.06) + 4 * Math.sin((s - 0.06) * 31) * Math.exp(-(s * 10 - Math.floor(s * 10)) * 3))]);
    }
    k.poly(tgt, C.red, 1.4, [5, 4]);
    k.poly(act, C.ink, 2.2);
    for (let s = Math.ceil((t - span) * 10) / 10; s <= t; s += 0.1) k.dot(X(s), yc - wp(s), 4, C.red);
    for (let s = Math.ceil((t - span) * 100) / 100; s <= t; s += 0.01) k.poly([[X(s), 352], [X(s), 360]], C.ink, 1, null, 0.5);
    for (let s = Math.ceil((t - span) * 10) / 10; s <= t; s += 0.1) k.poly([[X(s), 364], [X(s), 378]], C.red, 2);
    k.text('red dots: new target from the policy every 100 ms (10 Hz)', 450, 30, { size: 13, color: C.red, align: 'center' });
    k.text('solid line: the joint, corrected by the servo every few ms (here 100 Hz drawn; real arms 125–1000 Hz)', 450, 400, { size: 13, align: 'center' });
  };

  function run(canvas, name) {
    const draw = A[name];
    if (!draw) return () => {};
    const ctx = canvas.getContext('2d');
    let C = colors();
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const onScheme = () => { C = colors(); };
    mq.addEventListener('change', onScheme);
    const k = () => kit(ctx, C);
    let raf = 0;
    const t0 = performance.now();
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    function frame(now) {
      const dpr = window.devicePixelRatio || 1;
      const cw = canvas.clientWidth, ch = canvas.clientHeight;
      if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
        canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr);
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const s = Math.min(cw / W, ch / H);
      ctx.setTransform(s * dpr, 0, 0, s * dpr, (cw - W * s) / 2 * dpr, (ch - H * s) / 2 * dpr);
      draw(ctx, reduced ? 6.9 : (now - t0) / 1000, C, k());
      if (!reduced) raf = requestAnimationFrame(frame);
    }
    raf = requestAnimationFrame(frame);
    return () => { cancelAnimationFrame(raf); mq.removeEventListener('change', onScheme); };
  }

  window.Anim = { run, names: Object.keys(A) };
})();
