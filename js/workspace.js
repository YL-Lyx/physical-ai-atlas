/* Project workspace: directory tree, code viewer, tasks and runs. Needs the local server. */
(function () {
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const KINDS = ['check', 'data', 'simulate', 'train', 'evaluate', 'deploy', 'other'];
  const IMG = /\.(png|jpe?g|gif|webp|svg)$/i;

  const Api = {
    ok: null,
    async health() {
      try {
        const r = await fetch('api/health', { cache: 'no-store' });
        this.ok = r.ok && (await r.json()).ok === true;
      } catch (e) { this.ok = false; }
      return this.ok;
    },
    async get(p) {
      const r = await fetch('api/' + p, { cache: 'no-store', headers: { 'X-Atlas': '1' } });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || r.statusText);
      return j;
    },
    async post(p, body) {
      const r = await fetch('api/' + p, { method: 'POST', headers: { 'X-Atlas': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok && r.status !== 409) throw new Error(j.error || r.statusText);
      return Object.assign({ _status: r.status }, j);
    },
    projects: null,
    async listProjects(force) {
      if (!this.ok) return [];
      if (!this.projects || force) this.projects = (await this.get('projects')).projects;
      return this.projects;
    },
  };

  const KW = {
    py: 'False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield self',
    js: 'async await break case catch class const continue default delete do else export extends false finally for from function if import in instanceof let new null return switch this throw true try typeof undefined var void while yield',
    sh: 'if then else elif fi for do done case esac function export source local return in while until set unset echo cd',
  };
  const LANG = { py: 'py', pyi: 'py', js: 'js', mjs: 'js', ts: 'js', json: 'js', sh: 'sh', bash: 'sh', yaml: 'sh', yml: 'sh', toml: 'sh', cfg: 'sh', ini: 'sh', txt: '', md: '' };

  function highlight(text, ext) {
    const lang = LANG[ext];
    if (lang == null || lang === '') return esc(text);
    const words = new Set(KW[lang].split(' '));
    const comment = lang === 'js' ? '\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/' : '#[^\\n]*';
    const re = new RegExp(`(${comment})|("""[\\s\\S]*?"""|'''[\\s\\S]*?'''|"(?:\\\\.|[^"\\\\\\n])*"|'(?:\\\\.|[^'\\\\\\n])*')|(\\b\\d+(?:\\.\\d+)?(?:[eE]-?\\d+)?\\b)|([A-Za-z_]\\w*)`, 'g');
    let out = '', last = 0, m;
    while ((m = re.exec(text))) {
      out += esc(text.slice(last, m.index));
      const [tok, c, s, n, w] = m;
      if (c) out += `<span class="tc">${esc(tok)}</span>`;
      else if (s) out += `<span class="ts">${esc(tok)}</span>`;
      else if (n) out += `<span class="tn">${esc(tok)}</span>`;
      else if (w && words.has(w)) out += `<span class="tk">${esc(tok)}</span>`;
      else if (w && text[re.lastIndex] === '(') out += `<span class="tf">${esc(tok)}</span>`;
      else out += esc(tok);
      last = re.lastIndex;
    }
    return out + esc(text.slice(last));
  }

  const size = (n) => n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`;
  const when = (t) => new Date(t * 1000).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  const dur = (a, b) => { const s = Math.round((b || Date.now() / 1000) - a); return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${Math.floor(s / 3600)}h ${Math.floor(s % 3600 / 60)}m`; };

  /* Add-project dialog. Resolves with the project id, or null. */
  function addProjectDialog(attachKey, attachLabel) {
    return new Promise(async (resolve) => {
      const existing = await Api.listProjects(true).catch(() => []);
      const dlg = document.createElement('dialog');
      dlg.className = 'dlg';
      const others = existing.filter((p) => !attachKey || !(p.attach || []).includes(attachKey));
      dlg.innerHTML = `<form method="dialog">
        <h2>${attachKey ? 'Add a project to ' + esc(attachLabel) : 'Add a project'}</h2>
        ${attachKey && others.length ? `<label>Use an existing project<select name="existing"><option value="">New project…</option>${others.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}</select></label>` : ''}
        <div class="newp">
          <label>Name<input name="name" required placeholder="e.g. ACT on ALOHA sim"></label>
          <label>Description<input name="description" placeholder="optional"></label>
          <label>Runs on<select name="runner"><option value="local">This computer</option><option value="wsl">WSL (Linux)</option></select></label>
          <label class="f-local">Folder<input name="path" placeholder="C:\\path\\to\\project"></label>
          <label class="f-wsl" hidden>WSL distribution<input name="distro" value="Ubuntu"></label>
          <label class="f-wsl" hidden>Linux folder<input name="cwd" placeholder="/home/you/project"></label>
        </div>
        <p class="err" hidden></p>
        <menu><button value="cancel" formnovalidate>Cancel</button><button value="ok" class="primary">Add</button></menu>
      </form>`;
      document.body.appendChild(dlg);
      const f = dlg.querySelector('form');
      const sync = () => {
        const wsl = f.runner.value === 'wsl', ex = f.existing && f.existing.value;
        dlg.querySelector('.newp').hidden = !!ex;
        f.name.required = !ex;
        dlg.querySelectorAll('.f-wsl').forEach((e) => (e.hidden = !wsl));
        dlg.querySelector('.f-local').hidden = wsl;
      };
      f.addEventListener('change', sync);
      sync();
      f.addEventListener('submit', async (ev) => {
        if (ev.submitter && ev.submitter.value === 'cancel') return;
        ev.preventDefault();
        const err = dlg.querySelector('.err');
        try {
          let id;
          if (f.existing && f.existing.value) {
            id = f.existing.value;
            await Api.post(`projects/${encodeURIComponent(id)}/attach`, { key: attachKey });
          } else {
            const runner = f.runner.value === 'wsl' ? { type: 'wsl', distro: f.distro.value.trim(), cwd: f.cwd.value.trim() } : { type: 'local' };
            const res = await Api.post('projects', { name: f.name.value.trim(), description: f.description.value.trim(), path: f.path.value.trim(), runner, attach: attachKey ? [attachKey] : [] });
            id = res.id;
          }
          Api.projects = null;
          dlg.close(); dlg.remove(); resolve(id);
        } catch (e) { err.textContent = e.message; err.hidden = false; }
      });
      dlg.addEventListener('close', () => { if (dlg.isConnected) { dlg.remove(); resolve(null); } });
      dlg.showModal();
    });
  }

  function taskDialog() {
    return new Promise((resolve) => {
      const dlg = document.createElement('dialog');
      dlg.className = 'dlg';
      dlg.innerHTML = `<form method="dialog"><h2>Add a task</h2>
        <label>Label<input name="label" required placeholder="e.g. Train for 80k steps"></label>
        <label>Kind<select name="kind">${KINDS.map((k) => `<option>${k}</option>`).join('')}</select></label>
        <label>Command<textarea name="command" required rows="3" placeholder="runs in the project folder"></textarea></label>
        <label class="row"><input type="checkbox" name="real_robot"> Moves a real robot (asks before each run)</label>
        <menu><button value="cancel" formnovalidate>Cancel</button><button value="ok" class="primary">Add</button></menu></form>`;
      document.body.appendChild(dlg);
      const f = dlg.querySelector('form');
      dlg.addEventListener('close', () => {
        const ok = dlg.returnValue === 'ok';
        const v = ok ? { label: f.label.value.trim(), kind: f.kind.value, command: f.command.value.trim(), real_robot: f.real_robot.checked } : null;
        dlg.remove(); resolve(v);
      });
      dlg.showModal();
    });
  }

  /* Render one project into `root`. Returns a teardown function. */
  function render(root, pid, opts) {
    opts = opts || {};
    let project = null, selectedRun = null, logOffset = 0, pollTimer = 0, listTimer = 0, alive = true;
    root.innerHTML = `<div class="v ws">
      <header class="wsh"><div class="wsh-t"><div class="kick">Project</div><h1>…</h1><p class="lede"></p><div class="meta"></div></div><div class="tasks"></div></header>
      <div class="wsb"><nav class="tree" aria-label="Files"></nav><section class="file"><div class="empty">Select a file to read it.</div></section></div>
      <section class="runs"><button type="button" class="runs-h">Runs</button><div class="runs-b"><ul class="runl"></ul><pre class="log" tabindex="0"></pre></div></section>
    </div>`;
    const $ = (s) => root.querySelector(s);
    const tree = $('.tree'), file = $('.file'), tasks = $('.tasks'), runs = $('.runs');

    if (!Api.ok) {
      $('h1').textContent = 'Projects need the local server';
      $('.lede').innerHTML = 'Start it on your computer with <code>python server/atlas_server.py --open</code>, then open this page from <code>http://127.0.0.1:8765</code>.';
      $('.wsb').remove(); runs.remove();
      return () => {};
    }

    async function load() {
      const all = await Api.listProjects(true);
      project = all.find((p) => p.id === pid);
      if (!project) { $('h1').textContent = 'Unknown project'; return; }
      $('h1').textContent = project.name;
      $('.kick').textContent = `Project · ${project.runner === 'wsl' ? 'runs in WSL' : 'runs on this computer'}`;
      $('.lede').textContent = project.description || '';
      $('.meta').innerHTML = `<code title="Folder">${esc(project.path)}</code>` + (project.attach || []).map((k) => {
        const lab = opts.labelFor ? opts.labelFor(k) : k;
        return lab ? `<a class="chip tiny" href="#/m/${esc(k)}">${esc(lab)}</a>` : '';
      }).join('');
      renderTasks();
      loadDir('', tree);
      refreshRuns();
    }

    function renderTasks() {
      const by = {};
      for (const t of project.tasks) (by[t.kind || 'other'] = by[t.kind || 'other'] || []).push(t);
      tasks.innerHTML = KINDS.filter((k) => by[k]).map((k) => `<div class="tg"><span class="tgk">${k}</span>${by[k].map((t) =>
        `<span class="tbw"><button type="button" class="tb${t.real_robot ? ' robot' : ''}" data-t="${esc(t.id)}" title="${esc(t.command || '')}">▶ ${esc(t.label)}</button><button type="button" class="tx" data-del="${esc(t.id)}" aria-label="Remove task ${esc(t.label)}">×</button></span>`).join('')}</div>`).join('')
        + '<button type="button" class="tb add" data-add="1">+ Task</button>';
    }

    tasks.addEventListener('click', async (ev) => {
      const b = ev.target.closest('button');
      if (!b) return;
      if (b.dataset.add) {
        const v = await taskDialog();
        if (!v) return;
        await Api.post(`projects/${encodeURIComponent(pid)}/tasks`, v);
        await load();
        return;
      }
      if (b.dataset.del) {
        const t = project.tasks.find((x) => x.id === b.dataset.del);
        if (!t || !confirm(`Remove the task “${t.label}”? Its past runs stay.`)) return;
        await Api.post(`projects/${encodeURIComponent(pid)}/tasks/${encodeURIComponent(t.id)}/delete`);
        await load();
        return;
      }
      const t = project.tasks.find((x) => x.id === b.dataset.t);
      if (!t) return;
      let res = await Api.post(`projects/${encodeURIComponent(pid)}/runs`, { task: t.id });
      if (res._status === 409 && res.needs_confirm) {
        if (!confirm(`This task moves a real robot:\n\n${t.label}\n\nMake sure the workspace is clear and the emergency stop is in reach. Start it?`)) return;
        res = await Api.post(`projects/${encodeURIComponent(pid)}/runs`, { task: t.id, confirm: true });
      }
      runs.classList.add('open');
      selectRun(res.id);
      refreshRuns();
    });

    async function loadDir(path, host) {
      host.innerHTML = '<div class="muted pad">Loading…</div>';
      try {
        const { entries } = await Api.get(`projects/${encodeURIComponent(pid)}/tree?path=${encodeURIComponent(path)}`);
        host.innerHTML = entries.length ? '' : '<div class="muted pad">Empty</div>';
        for (const e of entries) {
          const p = path ? `${path}/${e.name}` : e.name;
          const b = document.createElement('button');
          b.type = 'button';
          b.className = `ti ${e.dir ? 'dir' : 'fil'}`;
          b.dataset.path = p;
          b.innerHTML = `<span class="tw">${e.dir ? '▸' : ''}</span>${esc(e.name)}${e.dir ? '' : `<span class="ts2">${size(e.size)}</span>`}`;
          host.appendChild(b);
          if (e.dir) {
            const c = document.createElement('div');
            c.className = 'tch'; c.hidden = true;
            host.appendChild(c);
          }
        }
      } catch (e) { host.innerHTML = `<div class="err pad">${esc(e.message)}</div>`; }
    }

    tree.addEventListener('click', (ev) => {
      const b = ev.target.closest('.ti');
      if (!b) return;
      if (b.classList.contains('dir')) {
        const c = b.nextElementSibling;
        c.hidden = !c.hidden;
        b.querySelector('.tw').textContent = c.hidden ? '▸' : '▾';
        if (!c.hidden && !c.dataset.loaded) { c.dataset.loaded = '1'; loadDir(b.dataset.path, c); }
      } else {
        tree.querySelectorAll('.ti.sel').forEach((x) => x.classList.remove('sel'));
        b.classList.add('sel');
        openFile(b.dataset.path);
      }
    });

    async function openFile(path) {
      const head = `<div class="fh"><code>${esc(path)}</code></div>`;
      if (IMG.test(path)) {
        file.innerHTML = `${head}<div class="fimg"><img alt="${esc(path)}" src="api/projects/${encodeURIComponent(pid)}/raw?path=${encodeURIComponent(path)}"></div>`;
        return;
      }
      file.innerHTML = `${head}<div class="muted pad">Loading…</div>`;
      try {
        const f = await Api.get(`projects/${encodeURIComponent(pid)}/file?path=${encodeURIComponent(path)}`);
        if (f.binary) { file.innerHTML = `${head}<div class="muted pad">Binary file, ${size(f.size)}.</div>`; return; }
        const ext = (path.split('.').pop() || '').toLowerCase();
        const lines = f.text.split('\n').length;
        file.innerHTML = `<div class="fh"><code>${esc(path)}</code><span>${size(f.size)}${f.truncated ? ' · first 512 KB' : ''}</span></div>
          <div class="code"><pre class="ln">${Array.from({ length: lines }, (_, i) => i + 1).join('\n')}</pre><pre class="src">${highlight(f.text, ext)}</pre></div>`;
      } catch (e) { file.innerHTML = `${head}<div class="err pad">${esc(e.message)}</div>`; }
    }

    async function refreshRuns() {
      if (!alive) return;
      clearTimeout(listTimer);
      try {
        const { runs: list } = await Api.get(`projects/${encodeURIComponent(pid)}/runs`);
        const running = list.filter((r) => r.status === 'running').length;
        $('.runs-h').innerHTML = `Runs <span class="muted">${list.length}${running ? ` · <b class="live">${running} running</b>` : ''}</span>`;
        $('.runl').innerHTML = list.length ? list.map((r) => `<li><button type="button" class="rl${r.id === selectedRun ? ' sel' : ''}" data-r="${esc(r.id)}"><span class="st st-${r.status}"></span><span class="rn">${esc(r.label)}</span><span class="muted">${when(r.started)} · ${dur(r.started, r.ended)}</span></button>${r.status === 'running' ? `<button type="button" class="stop" data-stop="${esc(r.id)}">Stop</button>` : ''}</li>`).join('') : '<li class="muted pad">No runs yet. Start a task above.</li>';
        if (running) listTimer = setTimeout(refreshRuns, 3000);
      } catch (e) { /* server gone */ }
    }

    runs.addEventListener('click', async (ev) => {
      if (ev.target.closest('.runs-h')) { runs.classList.toggle('open'); return; }
      const s = ev.target.closest('[data-stop]');
      if (s) { await Api.post(`projects/${encodeURIComponent(pid)}/runs/${encodeURIComponent(s.dataset.stop)}/stop`); setTimeout(refreshRuns, 800); return; }
      const r = ev.target.closest('[data-r]');
      if (r) selectRun(r.dataset.r);
    });

    function selectRun(id) {
      selectedRun = id; logOffset = 0;
      $('.log').textContent = '';
      root.querySelectorAll('.rl').forEach((b) => b.classList.toggle('sel', b.dataset.r === id));
      pollLog();
    }

    async function pollLog() {
      clearTimeout(pollTimer);
      if (!alive || !selectedRun) return;
      const id = selectedRun;
      try {
        const j = await Api.get(`projects/${encodeURIComponent(pid)}/runs/${encodeURIComponent(id)}/log?offset=${logOffset}`);
        if (id !== selectedRun) return;
        const log = $('.log');
        const atEnd = log.scrollTop + log.clientHeight >= log.scrollHeight - 30;
        if (j.text) { log.textContent += j.text; logOffset = j.offset; if (atEnd) log.scrollTop = log.scrollHeight; }
        if (j.status === 'running' || j.text) pollTimer = setTimeout(pollLog, j.status === 'running' ? 1000 : 50);
        else refreshRuns();
      } catch (e) { /* ignore */ }
    }

    load().catch((e) => { $('h1').textContent = 'Could not load the project'; $('.lede').textContent = e.message; });
    return () => { alive = false; clearTimeout(pollTimer); clearTimeout(listTimer); };
  }

  window.Workspace = { Api, render, addProjectDialog, esc };
})();
