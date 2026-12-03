/* Dream Journal: a small, dependency-free web app.
 * All data stays in this browser's localStorage. Use Export/Import to move it.
 */
(function () {
  'use strict';

  var STORE_KEY = 'dj.dreams.v1';
  var DRAFT_KEY = 'dj.draft.v1';
  var META_KEY = 'dj.meta.v1';
  var DEFAULT_TAGS = ['nightmare', 'recurring', 'flying', 'falling', 'chased', 'family', 'friends', 'work', 'school', 'water'];
  var MOODS = [
    { v: 1, e: '😣', l: 'Awful' },
    { v: 2, e: '😕', l: 'Uneasy' },
    { v: 3, e: '😐', l: 'Neutral' },
    { v: 4, e: '🙂', l: 'Good' },
    { v: 5, e: '😄', l: 'Wonderful' }
  ];

  var app = document.getElementById('app');
  var fab = document.getElementById('fab');
  var toastEl = document.getElementById('toast');
  var importInput = document.getElementById('importFile');

  // UI state that survives re-renders of the list
  var listState = { q: '', filter: 'all' };

  /* ---------- Storage ---------- */
  function readJSON(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) { return fallback; }
  }
  function writeJSON(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; }
    catch (e) { toast('Could not save. Storage may be full or blocked.'); return false; }
  }
  function loadDreams() {
    var d = readJSON(STORE_KEY, []);
    return Array.isArray(d) ? d : [];
  }
  function saveDreams(list) { return writeJSON(STORE_KEY, list); }
  function getMeta() { return readJSON(META_KEY, {}); }
  function setMeta(patch) { var m = getMeta(); Object.assign(m, patch); writeJSON(META_KEY, m); }

  function sortDreams(list) {
    return list.slice().sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      return (b.createdAt || '').localeCompare(a.createdAt || '');
    });
  }
  function findDream(id) {
    return loadDreams().filter(function (d) { return d.id === id; })[0] || null;
  }
  function upsertDream(dream) {
    var list = loadDreams();
    var i = list.findIndex(function (d) { return d.id === dream.id; });
    if (i >= 0) list[i] = dream; else list.push(dream);
    return saveDreams(list);
  }
  function deleteDream(id) {
    saveDreams(loadDreams().filter(function (d) { return d.id !== id; }));
  }

  /* ---------- Helpers ---------- */
  function uid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  }
  function todayISO() {
    var d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function parseISODate(s) {
    var p = (s || '').split('-');
    return new Date(+p[0], (+p[1] || 1) - 1, +p[2] || 1);
  }
  function fmtDate(s, opts) {
    return parseISODate(s).toLocaleDateString(undefined, opts || { weekday: 'short', month: 'short', day: 'numeric' });
  }
  function fmtMonth(s) {
    return parseISODate(s).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function escRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  function highlight(text, q) {
    var safe = esc(text);
    if (!q) return safe;
    var re = new RegExp('(' + escRe(esc(q)) + ')', 'ig');
    return safe.replace(re, '<mark>$1</mark>');
  }
  function normTag(t) { return String(t || '').trim().toLowerCase().replace(/^#/, '').replace(/\s+/g, ' ').slice(0, 30); }
  function autoTitle(text) {
    var line = (text || '').trim().split(/\n/)[0] || '';
    var words = line.split(/\s+/).slice(0, 7).join(' ');
    return words.length < line.length ? words + '…' : words;
  }
  function moodOf(v) { return MOODS.filter(function (m) { return m.v === v; })[0]; }
  function stars(n) { var s = ''; for (var i = 1; i <= 5; i++) s += i <= n ? '★' : '☆'; return s; }

  var toastTimer;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('show'); }, 2600);
  }

  function allTags() {
    var counts = {};
    loadDreams().forEach(function (d) { (d.tags || []).forEach(function (t) { counts[t] = (counts[t] || 0) + 1; }); });
    return Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a] || a.localeCompare(b); });
  }

  /* ---------- Router ---------- */
  function route() {
    var h = location.hash.replace(/^#/, '') || '/';
    var parts = h.split('/').filter(Boolean);
    fab.hidden = parts.length > 0;
    window.scrollTo(0, 0);
    if (parts[0] === 'new') return renderForm(null);
    if (parts[0] === 'edit' && parts[1]) return renderForm(findDream(decodeURIComponent(parts[1])));
    if (parts[0] === 'dream' && parts[1]) return renderDetail(decodeURIComponent(parts[1]));
    if (parts[0] === 'settings') return renderSettings();
    return renderList();
  }
  window.addEventListener('hashchange', route);

  /* ---------- List view ---------- */
  function matches(d, q, filter) {
    if (filter === 'lucid' && !d.lucid) return false;
    if (filter.indexOf('tag:') === 0 && (d.tags || []).indexOf(filter.slice(4)) < 0) return false;
    if (!q) return true;
    var hay = [d.title, d.text, (d.tags || []).join(' ')].join(' ').toLowerCase();
    return q.toLowerCase().split(/\s+/).every(function (w) { return hay.indexOf(w) >= 0; });
  }

  function renderList() {
    document.title = 'Dream Journal';
    var dreams = loadDreams();
    if (!dreams.length) {
      app.innerHTML =
        '<div class="empty"><div class="big-moon"></div>' +
        '<h2>No dreams yet</h2>' +
        '<p>Tap <strong>+</strong> when you wake up to write down what you remember, before it fades.</p>' +
        '<p><a href="#/new" class="btn primary" style="flex:none">Record a dream</a></p>' +
        '<p class="hint">Moving from another device? <a href="#/settings">Import a backup</a>.</p></div>';
      return;
    }
    var tags = allTags().slice(0, 12);
    var chips = '<button class="chip" data-filter="all">All</button>' +
      '<button class="chip" data-filter="lucid">Lucid</button>' +
      tags.map(function (t) { return '<button class="chip" data-filter="tag:' + esc(t) + '">#' + esc(t) + '</button>'; }).join('');

    app.innerHTML =
      '<label class="sr-only" for="q">Search dreams</label>' +
      '<input id="q" class="search" type="search" placeholder="Search dreams, people, places…" autocomplete="off" value="' + esc(listState.q) + '">' +
      '<div class="chips" role="group" aria-label="Filter">' + chips + '</div>' +
      '<div id="results"></div>';

    var qEl = document.getElementById('q');
    qEl.addEventListener('input', function () { listState.q = qEl.value; renderResults(); });
    app.querySelectorAll('.chip').forEach(function (c) {
      c.addEventListener('click', function () {
        listState.filter = listState.filter === c.dataset.filter ? 'all' : c.dataset.filter;
        renderResults();
      });
    });
    // If the saved filter refers to a tag that no longer exists, reset it
    if (!app.querySelector('.chip[data-filter="' + cssEsc(listState.filter) + '"]')) listState.filter = 'all';
    renderResults();
  }

  function cssEsc(s) { return window.CSS && CSS.escape ? CSS.escape(s) : s.replace(/"/g, '\\"'); }

  function renderResults() {
    var q = listState.q.trim();
    app.querySelectorAll('.chip').forEach(function (c) { c.setAttribute('aria-pressed', String(c.dataset.filter === listState.filter)); });
    var all = sortDreams(loadDreams());
    var shown = all.filter(function (d) { return matches(d, q, listState.filter); });
    var out = document.getElementById('results');

    var lucidCount = all.filter(function (d) { return d.lucid; }).length;
    var stat = (q || listState.filter !== 'all')
      ? shown.length + ' of ' + all.length + ' dreams'
      : all.length + (all.length === 1 ? ' dream' : ' dreams') + (lucidCount ? ' · ' + lucidCount + ' lucid' : '') + streakText(all);

    if (!shown.length) {
      out.innerHTML = '<p class="stats">' + esc(stat) + '</p><div class="empty"><p>Nothing matches that search.</p></div>';
      return;
    }
    var html = '<p class="stats">' + esc(stat) + '</p>';
    var lastMonth = '';
    shown.forEach(function (d) {
      var m = fmtMonth(d.date);
      if (m !== lastMonth) { html += '<h2 class="month">' + esc(m) + '</h2>'; lastMonth = m; }
      var mood = moodOf(d.mood);
      html += '<a class="card" href="#/dream/' + encodeURIComponent(d.id) + '">' +
        '<div class="card-head"><h3 class="card-title">' + highlight(d.title || autoTitle(d.text) || 'Untitled dream', q) + '</h3>' +
        '<span class="card-date">' + esc(fmtDate(d.date)) + '</span></div>' +
        (d.text ? '<p class="card-snippet">' + highlight(snippet(d.text, q), q) + '</p>' : '') +
        '<div class="card-meta">' +
          (mood ? '<span title="' + esc(mood.l) + '">' + mood.e + '</span>' : '') +
          (d.lucid ? '<span class="tag badge-lucid">lucid</span>' : '') +
          (d.tags || []).map(function (t) { return '<span class="tag">#' + highlight(t, q) + '</span>'; }).join('') +
        '</div></a>';
    });
    out.innerHTML = html;
  }

  function snippet(text, q) {
    var t = text.replace(/\s+/g, ' ').trim();
    if (!q) return t.slice(0, 220);
    var i = t.toLowerCase().indexOf(q.toLowerCase().split(/\s+/)[0]);
    if (i < 60) return t.slice(0, 220);
    return '…' + t.slice(i - 40, i + 180);
  }

  function streakText(all) {
    // Consecutive mornings (ending today or yesterday) with at least one dream recorded
    var days = {};
    all.forEach(function (d) { days[d.date] = true; });
    var d = new Date(); var n = 0;
    var iso = function (x) { return x.getFullYear() + '-' + pad(x.getMonth() + 1) + '-' + pad(x.getDate()); };
    if (!days[iso(d)]) d.setDate(d.getDate() - 1);
    while (days[iso(d)]) { n++; d.setDate(d.getDate() - 1); }
    return n >= 2 ? ' · ' + n + '-day streak' : '';
  }

  /* ---------- Detail view ---------- */
  function renderDetail(id) {
    var d = findDream(id);
    if (!d) { app.innerHTML = '<a class="back" href="#/">‹ All dreams</a><div class="empty"><p>That dream could not be found.</p></div>'; return; }
    var title = d.title || autoTitle(d.text) || 'Untitled dream';
    document.title = title + ' · Dream Journal';
    var mood = moodOf(d.mood);
    app.innerHTML =
      '<a class="back" href="#/">‹ All dreams</a>' +
      '<p class="detail-date">' + esc(fmtDate(d.date, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })) + '</p>' +
      '<h1 class="detail-title">' + esc(title) + '</h1>' +
      '<div class="detail-meta">' +
        (mood ? '<span>' + mood.e + ' ' + esc(mood.l) + '</span>' : '') +
        (d.vividness ? '<span title="Vividness" style="color:var(--star)">' + stars(d.vividness) + '</span>' : '') +
        (d.lucid ? '<span class="tag badge-lucid">lucid</span>' : '') +
        (d.tags || []).map(function (t) { return '<a class="tag" style="text-decoration:none" href="#/" data-tag="' + esc(t) + '">#' + esc(t) + '</a>'; }).join('') +
      '</div>' +
      (d.text ? '<div class="detail-body">' + esc(d.text) + '</div>' : '') +
      '<div class="actions">' +
        '<a class="btn primary" href="#/edit/' + encodeURIComponent(d.id) + '">Edit</a>' +
        '<button class="btn danger" id="del">Delete</button>' +
      '</div>';

    app.querySelectorAll('[data-tag]').forEach(function (a) {
      a.addEventListener('click', function () { listState.filter = 'tag:' + a.dataset.tag; listState.q = ''; });
    });
    var del = document.getElementById('del');
    var armed = false;
    del.addEventListener('click', function () {
      if (!armed) { armed = true; del.textContent = 'Tap again to delete'; setTimeout(function () { armed = false; del.textContent = 'Delete'; }, 3500); return; }
      deleteDream(d.id);
      toast('Dream deleted');
      location.hash = '#/';
    });
  }

  /* ---------- New / edit form ---------- */
  function renderForm(existing) {
    var isNew = !existing;
    if (!isNew && !existing.id) existing = null;
    var draft = isNew ? readJSON(DRAFT_KEY, null) : null;
    var d = existing || draft || { id: uid(), date: todayISO(), title: '', text: '', mood: 0, vividness: 0, lucid: false, tags: [] };
    d = JSON.parse(JSON.stringify(d));
    if (!Array.isArray(d.tags)) d.tags = [];
    document.title = (isNew ? 'New dream' : 'Edit dream') + ' · Dream Journal';

    app.innerHTML =
      '<a class="back" href="' + (isNew ? '#/' : '#/dream/' + encodeURIComponent(d.id)) + '">‹ ' + (isNew ? 'All dreams' : 'Back') + '</a>' +
      '<h1 class="page-title">' + (isNew ? 'What did you dream?' : 'Edit dream') + '</h1>' +
      (draft ? '<p class="hint" style="margin-top:-8px;margin-bottom:14px">Restored your unsaved draft. <a href="#" id="discard">Start over</a></p>' : '') +
      '<form id="f" novalidate>' +
        '<div class="field"><label for="text">The dream</label>' +
          '<textarea id="text" placeholder="Write whatever you remember: places, people, feelings, fragments. Tap the microphone on your keyboard to dictate.">' + esc(d.text) + '</textarea></div>' +
        '<div class="row">' +
          '<div class="field"><label for="title">Title <span style="font-weight:400">(optional)</span></label>' +
            '<input id="title" type="text" maxlength="120" placeholder="Leave blank to use the first words" value="' + esc(d.title) + '"></div>' +
          '<div class="field" style="flex:0 1 180px"><label for="date">Morning of</label>' +
            '<input id="date" type="date" value="' + esc(d.date) + '" max="' + todayISO() + '"></div>' +
        '</div>' +
        '<div class="field"><span class="label" id="moodL">How did it feel?</span>' +
          '<div class="scale" role="group" aria-labelledby="moodL">' +
            MOODS.map(function (m) { return '<button type="button" data-mood="' + m.v + '" aria-label="' + m.l + '" title="' + m.l + '">' + m.e + '</button>'; }).join('') +
          '</div></div>' +
        '<div class="field"><span class="label" id="vivL">How vivid?</span>' +
          '<div class="scale stars" role="group" aria-labelledby="vivL">' +
            [1, 2, 3, 4, 5].map(function (n) { return '<button type="button" data-viv="' + n + '" aria-label="' + n + ' of 5">★</button>'; }).join('') +
          '</div></div>' +
        '<div class="field"><label class="toggle"><input type="checkbox" id="lucid"' + (d.lucid ? ' checked' : '') + '> I knew I was dreaming (lucid)</label></div>' +
        '<div class="field"><label for="tagIn">Tags</label>' +
          '<div class="tag-input" id="tagBox"><input id="tagIn" type="text" placeholder="Add a tag, then Enter" autocomplete="off" autocapitalize="none" enterkeyhint="done"></div>' +
          '<div class="suggest" id="suggest"></div></div>' +
        '<div class="actions">' +
          '<button type="submit" class="btn primary">Save dream</button>' +
          (isNew ? '' : '<a class="btn ghost" href="#/dream/' + encodeURIComponent(d.id) + '">Cancel</a>') +
        '</div>' +
      '</form>';

    var f = document.getElementById('f');
    var textEl = document.getElementById('text');
    var titleEl = document.getElementById('title');
    var dateEl = document.getElementById('date');
    var lucidEl = document.getElementById('lucid');
    var tagIn = document.getElementById('tagIn');
    var tagBox = document.getElementById('tagBox');
    var suggestEl = document.getElementById('suggest');

    function syncScales() {
      app.querySelectorAll('[data-mood]').forEach(function (b) { b.setAttribute('aria-pressed', String(+b.dataset.mood === d.mood)); });
      app.querySelectorAll('[data-viv]').forEach(function (b) {
        b.classList.toggle('on', +b.dataset.viv <= d.vividness);
        b.setAttribute('aria-pressed', String(+b.dataset.viv === d.vividness));
      });
    }
    function renderTags() {
      tagBox.querySelectorAll('.tag').forEach(function (n) { n.remove(); });
      d.tags.forEach(function (t) {
        var span = document.createElement('span');
        span.className = 'tag';
        span.innerHTML = '#' + esc(t) + ' <button type="button" aria-label="Remove ' + esc(t) + '">×</button>';
        span.querySelector('button').addEventListener('click', function () { d.tags = d.tags.filter(function (x) { return x !== t; }); renderTags(); saveDraft(); });
        tagBox.insertBefore(span, tagIn);
      });
      var pool = allTags().concat(DEFAULT_TAGS).filter(function (t, i, a) { return a.indexOf(t) === i && d.tags.indexOf(t) < 0; }).slice(0, 10);
      suggestEl.innerHTML = pool.map(function (t) { return '<button type="button" data-add="' + esc(t) + '">+ ' + esc(t) + '</button>'; }).join('');
      suggestEl.querySelectorAll('[data-add]').forEach(function (b) { b.addEventListener('click', function () { addTag(b.dataset.add); }); });
    }
    function addTag(raw) {
      String(raw).split(',').map(normTag).filter(Boolean).forEach(function (t) { if (d.tags.indexOf(t) < 0) d.tags.push(t); });
      tagIn.value = '';
      renderTags(); saveDraft();
    }
    function collect() {
      d.text = textEl.value;
      d.title = titleEl.value.trim();
      d.date = dateEl.value || todayISO();
      d.lucid = lucidEl.checked;
      if (tagIn.value.trim()) addTag(tagIn.value);
    }
    var draftTimer;
    function saveDraft() {
      if (!isNew) return;
      clearTimeout(draftTimer);
      draftTimer = setTimeout(function () {
        collect();
        if (d.text.trim() || d.title) writeJSON(DRAFT_KEY, d); else localStorage.removeItem(DRAFT_KEY);
      }, 300);
    }

    app.querySelectorAll('[data-mood]').forEach(function (b) {
      b.addEventListener('click', function () { d.mood = d.mood === +b.dataset.mood ? 0 : +b.dataset.mood; syncScales(); saveDraft(); });
    });
    app.querySelectorAll('[data-viv]').forEach(function (b) {
      b.addEventListener('click', function () { d.vividness = d.vividness === +b.dataset.viv ? 0 : +b.dataset.viv; syncScales(); saveDraft(); });
    });
    tagIn.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addTag(tagIn.value); }
      else if (e.key === 'Backspace' && !tagIn.value && d.tags.length) { d.tags.pop(); renderTags(); saveDraft(); }
    });
    tagIn.addEventListener('blur', function () { if (tagIn.value.trim()) addTag(tagIn.value); });
    [textEl, titleEl, dateEl, lucidEl].forEach(function (el) { el.addEventListener('input', saveDraft); el.addEventListener('change', saveDraft); });

    var discard = document.getElementById('discard');
    if (discard) discard.addEventListener('click', function (e) { e.preventDefault(); localStorage.removeItem(DRAFT_KEY); renderForm(null); });

    f.addEventListener('submit', function (e) {
      e.preventDefault();
      collect();
      if (!d.text.trim() && !d.title) { toast('Write a few words about the dream first'); textEl.focus(); return; }
      var now = new Date().toISOString();
      if (!d.createdAt) d.createdAt = now;
      d.updatedAt = now;
      if (upsertDream(d)) {
        clearTimeout(draftTimer);
        localStorage.removeItem(DRAFT_KEY);
        toast(isNew ? 'Dream saved' : 'Changes saved');
        location.hash = '#/dream/' + encodeURIComponent(d.id);
      }
    });

    syncScales();
    renderTags();
    if (isNew && !d.text) textEl.focus();
  }

  /* ---------- Settings / backup ---------- */
  function renderSettings() {
    document.title = 'Settings · Dream Journal';
    var dreams = loadDreams();
    var meta = getMeta();
    var last = meta.lastExport ? new Date(meta.lastExport).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : 'never';
    var standalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone;

    app.innerHTML =
      '<a class="back" href="#/">‹ All dreams</a>' +
      '<h1 class="page-title">Backup &amp; settings</h1>' +
      '<section class="panel"><h2>Back up or move your dreams</h2>' +
        '<p>Your ' + dreams.length + (dreams.length === 1 ? ' dream is' : ' dreams are') + ' stored only on this device. Last backup: <strong>' + esc(last) + '</strong>.</p>' +
        '<p>Export saves a file you can keep in iCloud Drive or email to yourself. Import it on your laptop (or another phone) to copy the dreams over. Importing merges: nothing already on the device is lost.</p>' +
        '<div class="actions"><button class="btn primary" id="exp">Export backup</button><button class="btn" id="imp">Import backup</button></div>' +
      '</section>' +
      (standalone ? '' :
      '<section class="panel"><h2>Add to your iPhone home screen</h2>' +
        '<p>This makes it open like an app and keeps your data safer. Safari can clear storage for websites you have not visited in a while, but not for apps on the home screen.</p>' +
        '<ol><li>Open this page in Safari.</li><li>Tap the Share button.</li><li>Choose <strong>Add to Home Screen</strong>.</li></ol>' +
      '</section>') +
      '<section class="panel"><h2>About</h2><p>Dream Journal works offline and has no account or server. Nothing you write leaves this device unless you export it.</p></section>';

    document.getElementById('exp').addEventListener('click', exportData);
    document.getElementById('imp').addEventListener('click', function () { importInput.value = ''; importInput.click(); });
  }

  function exportData() {
    var payload = { app: 'dream-journal', version: 1, exportedAt: new Date().toISOString(), dreams: sortDreams(loadDreams()) };
    var json = JSON.stringify(payload, null, 2);
    var name = 'dreams-' + todayISO() + '.json';
    var blob = new Blob([json], { type: 'application/json' });
    var done = function () { setMeta({ lastExport: new Date().toISOString() }); if (location.hash === '#/settings') renderSettings(); };

    // On iPhone the share sheet is the friendliest way to save to Files or send to yourself
    try {
      var file = new File([blob], name, { type: 'application/json' });
      if (navigator.canShare && navigator.canShare({ files: [file] }) && /iPhone|iPad|Android/i.test(navigator.userAgent)) {
        navigator.share({ files: [file], title: 'Dream Journal backup' }).then(done).catch(function () {});
        return;
      }
    } catch (e) { /* fall through to download */ }
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    toast('Backup downloaded');
    done();
  }

  importInput.addEventListener('change', function () {
    var file = importInput.files && importInput.files[0];
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var data = JSON.parse(reader.result);
        var incoming = Array.isArray(data) ? data : data.dreams;
        if (!Array.isArray(incoming)) throw new Error('bad');
        var result = mergeDreams(incoming);
        toast('Imported: ' + result.added + ' new, ' + result.updated + ' updated');
        if (location.hash === '#/settings') renderSettings();
      } catch (e) {
        toast('That file is not a Dream Journal backup');
      }
    };
    reader.readAsText(file);
  });

  function mergeDreams(incoming) {
    var list = loadDreams();
    var byId = {};
    list.forEach(function (d, i) { byId[d.id] = i; });
    var added = 0, updated = 0;
    incoming.forEach(function (raw) {
      if (!raw || typeof raw !== 'object' || !raw.id) return;
      var d = {
        id: String(raw.id),
        date: /^\d{4}-\d{2}-\d{2}$/.test(raw.date) ? raw.date : todayISO(),
        title: String(raw.title || ''),
        text: String(raw.text || ''),
        mood: Math.max(0, Math.min(5, +raw.mood || 0)),
        vividness: Math.max(0, Math.min(5, +raw.vividness || 0)),
        lucid: !!raw.lucid,
        tags: Array.isArray(raw.tags) ? raw.tags.map(normTag).filter(Boolean) : [],
        createdAt: raw.createdAt || new Date().toISOString(),
        updatedAt: raw.updatedAt || raw.createdAt || new Date().toISOString()
      };
      if (d.id in byId) {
        var cur = list[byId[d.id]];
        if ((d.updatedAt || '') > (cur.updatedAt || '')) { list[byId[d.id]] = d; updated++; }
      } else {
        byId[d.id] = list.length; list.push(d); added++;
      }
    });
    saveDreams(list);
    return { added: added, updated: updated };
  }

  /* ---------- Boot ---------- */
  if (navigator.storage && navigator.storage.persist) { navigator.storage.persist().catch(function () {}); }
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js').catch(function () {}); });
  }
  route();
})();
