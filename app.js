/* Sleep Journal: a small, dependency-free web app.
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
    var query = {};
    if (h.indexOf('?') >= 0) {
      h.split('?')[1].split('&').forEach(function (kv) { var p = kv.split('='); query[p[0]] = decodeURIComponent(p[1] || ''); });
      h = h.split('?')[0];
    }
    var parts = h.split('/').filter(Boolean);
    fab.hidden = parts.length > 0;
    document.getElementById('tab-dreams').setAttribute('aria-current', parts[0] === 'sleep' || parts[0] === 'settings' ? 'false' : 'page');
    document.getElementById('tab-sleep').setAttribute('aria-current', parts[0] === 'sleep' ? 'page' : 'false');
    clearInterval(sleepTimer);
    window.scrollTo(0, 0);
    if (parts[0] === 'sleep') {
      if (parts[1] === 'new') return renderSleepForm(null, query.kind);
      if (parts[1] === 'health') return renderHealth();
      if (parts[1] === 'edit' && parts[2]) return renderSleepForm(findSleep(decodeURIComponent(parts[2])));
      return renderSleep();
    }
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
    document.title = 'Sleep Journal';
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
    document.title = title + ' · Sleep Journal';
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
    document.title = (isNew ? 'New dream' : 'Edit dream') + ' · Sleep Journal';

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

  /* ---------- Sleep log ---------- */
  var SLEEP_KEY = 'dj.sleep.v1';
  var KINDS = {
    night: { label: 'Night in bed', short: 'Night' },
    nap: { label: 'Nap', short: 'Nap' },
    missed: { label: 'Sleep the watch missed', short: 'Watch missed' }
  };
  var sleepTimer;

  function loadSleep() { var s = readJSON(SLEEP_KEY, []); return Array.isArray(s) ? s : []; }
  function saveSleep(list) { return writeJSON(SLEEP_KEY, list); }
  function findSleep(id) { return loadSleep().filter(function (s) { return s.id === id; })[0] || null; }
  function openNight() { return loadSleep().filter(function (s) { return s.kind === 'night' && !s.end; })[0] || null; }
  function upsertSleep(entry) {
    var list = loadSleep();
    var i = list.findIndex(function (s) { return s.id === entry.id; });
    if (i >= 0) list[i] = entry; else list.push(entry);
    return saveSleep(list);
  }
  function deleteSleep(id) { saveSleep(loadSleep().filter(function (s) { return s.id !== id; })); }

  function fmtTime(iso) { return new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }); }
  function minutesBetween(a, b) { return Math.round((new Date(b) - new Date(a)) / 60000); }
  function fmtDur(min) {
    if (min == null || isNaN(min)) return '';
    var h = Math.floor(min / 60), m = min % 60;
    return h ? h + 'h ' + pad(m) + 'm' : m + 'm';
  }
  function agoText(iso) {
    var m = minutesBetween(iso, new Date().toISOString());
    return m < 1 ? 'Just now' : fmtDur(m) + ' ago';
  }
  function isoDay(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function toLocalInput(iso) {
    var d = new Date(iso);
    return isoDay(d) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  function fromLocalInput(v) { var d = new Date(v); return isNaN(d) ? null : d.toISOString(); }
  // A sleep entry belongs to the day it ended (the morning you woke up)
  function sleepDay(s) { return isoDay(new Date(s.end || s.start)); }
  function sortSleep(list) { return list.slice().sort(function (a, b) { return (b.end || b.start).localeCompare(a.end || a.start); }); }

  function startNight() {
    if (openNight()) return;
    var now = new Date().toISOString();
    upsertSleep({ id: uid(), kind: 'night', start: now, end: null, note: '', createdAt: now, updatedAt: now });
    toast('Good night. Sleep well.');
    renderSleep();
  }
  function endNight() {
    var n = openNight();
    if (!n) return;
    var now = new Date().toISOString();
    n.end = now; n.updatedAt = now;
    upsertSleep(n);
    toast('Good morning. ' + fmtDur(minutesBetween(n.start, n.end)) + ' in bed.');
    renderSleep();
  }

  function renderSleep() {
    document.title = 'Sleep · Sleep Journal';
    var open = openNight();
    var all = sortSleep(loadSleep()).filter(function (s) { return s.end; });
    var html = '';

    if (open) {
      html += '<section class="panel status"><p class="big">In bed since</p>' +
        '<p class="clock">' + esc(fmtTime(open.start)) + '</p>' +
        (isoDay(new Date(open.start)) === todayISO() ? '' : '<p class="sub" style="margin:0">' + esc(fmtDate(isoDay(new Date(open.start)), { weekday: 'long' })) + '</p>') +
        '<p class="sub" id="elapsed">' + esc(agoText(open.start)) + '</p>' +
        '<button class="btn primary big-btn" id="up">☀️ Got up</button>' +
        '<div class="links"><a href="#/sleep/edit/' + encodeURIComponent(open.id) + '">Fix the time</a><button id="cancelNight">Cancel</button></div></section>';
    } else {
      var last = all.filter(function (s) { return s.kind === 'night'; })[0];
      var recent = last && (Date.now() - new Date(last.end)) < 3 * 3600 * 1000;
      if (recent) {
        var dreamed = loadDreams().some(function (d) { return d.date === todayISO(); });
        html += '<section class="panel morning"><p>Good morning. <strong>' + esc(fmtDur(minutesBetween(last.start, last.end))) + '</strong> in bed last night.</p>' +
          (dreamed ? '' : '<a class="btn" href="#/new">Record a dream</a>') + '</section>';
      }
      html += '<section class="panel status"><p class="big">Heading to sleep?</p>' +
        '<button class="btn primary big-btn" id="bed">🌙 Going to bed</button>' +
        '<div class="links"><a href="#/sleep/new?kind=nap">+ Add a nap</a><a href="#/sleep/new?kind=missed">+ Sleep the watch missed</a><a href="#/sleep/new?kind=night">+ Past night</a></div></section>';
    }

    // Link to Apple Watch import
    var hmeta = getMeta();
    html += '<a class="card watch-link" href="#/sleep/health"><span>⌚ Import Apple Watch sleep</span>' +
      '<span class="sleep-kind">' + (hmeta.lastHealthImport ? 'Last: ' + esc(new Date(hmeta.lastHealthImport).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })) : 'Set up') + ' ›</span></a>';

    // Pair each logged night with the watch session that overlaps it
    var sessions = watchSessions();
    var used = {};
    var pairs = {}; // night id -> session
    all.forEach(function (n) {
      if (n.kind !== 'night') return;
      var ns = +new Date(n.start), ne = +new Date(n.end), best = null, bestOv = 0;
      sessions.forEach(function (w, i) {
        if (used[i]) return;
        var ov = Math.min(ne, w.end) - Math.max(ns, w.start);
        if (ov > bestOv) { bestOv = ov; best = i; }
      });
      if (best != null) { used[best] = true; pairs[n.id] = sessions[best]; }
    });

    // 7-day summary
    var weekAgo = Date.now() - 7 * 24 * 3600 * 1000;
    var week = all.filter(function (s) { return new Date(s.end) >= weekAgo; });
    var nights = week.filter(function (s) { return s.kind === 'night'; });
    var avgNight = nights.length ? Math.round(nights.reduce(function (t, s) { return t + minutesBetween(s.start, s.end); }, 0) / nights.length) : null;
    var avgBed = nights.length ? avgClock(nights.map(function (s) { return s.start; })) : null;
    var extra = week.filter(function (s) { return s.kind !== 'night'; }).reduce(function (t, s) { return t + minutesBetween(s.start, s.end); }, 0);
    var watchNights = sessions.filter(function (w) { return w.end >= weekAgo && w.asleep >= 180; });
    var avgAsleep = watchNights.length ? Math.round(watchNights.reduce(function (t, w) { return t + w.asleep; }, 0) / watchNights.length) : null;
    var lats = nights.map(function (n) { return pairs[n.id] ? fallAsleepMin(n, pairs[n.id]) : null; }).filter(function (x) { return x != null; });
    var avgLat = lats.length ? Math.round(lats.reduce(function (t, x) { return t + x; }, 0) / lats.length) : null;
    if (all.length || sessions.length) {
      html += '<h2 class="month">Last 7 days</h2><div class="summary">' +
        '<div><b>' + (avgAsleep != null ? esc(fmtDur(avgAsleep)) : '–') + '</b><span>Avg. asleep (watch)</span></div>' +
        '<div><b>' + (avgLat != null ? esc(fmtDur(avgLat)) : '–') + '</b><span>Avg. time to fall asleep</span></div>' +
        '<div><b>' + (avgBed || '–') + '</b><span>Avg. bedtime</span></div>' +
        '<div><b>' + (avgNight != null ? esc(fmtDur(avgNight)) : '–') + '</b><span>Avg. night in bed</span></div></div>' +
        (extra ? '<p class="stats">Plus ' + esc(fmtDur(extra)) + ' of naps and missed sleep.</p>' : '') +
        (avgLat == null && nights.length && sessions.length ? '<p class="stats">Time to fall asleep appears once a night has both a “Going to bed” tap and watch data.</p>' : '');
    }

    // History grouped by morning: one card per night, plus anything unmatched, plus that morning's dream
    var dreamsByDay = {};
    loadDreams().forEach(function (d) { (dreamsByDay[d.date] = dreamsByDay[d.date] || []).push(d); });
    var byDay = {};
    function dayBucket(d) { return byDay[d] || (byDay[d] = { watch: [], manual: [] }); }
    sessions.forEach(function (w, i) { if (!used[i]) dayBucket(w.day).watch.push(w); });
    all.forEach(function (s) { dayBucket(sleepDay(s)).manual.push(s); });
    Object.keys(byDay).forEach(function (day) { if (dreamsByDay[day]) byDay[day].dreams = dreamsByDay[day]; });
    Object.keys(byDay).sort().reverse().slice(0, 45).forEach(function (day) {
      html += '<h2 class="month">' + esc(fmtDate(day, { weekday: 'long', month: 'short', day: 'numeric' })) + '</h2>';
      byDay[day].manual.sort(function (a, b) { return a.start.localeCompare(b.start); }).forEach(function (s) {
        if (pairs[s.id]) { html += nightCard(s, pairs[s.id]); return; }
        html += '<a class="card sleep-row" href="#/sleep/edit/' + encodeURIComponent(s.id) + '"><div>' +
          '<div class="sleep-kind">' + esc(KINDS[s.kind] ? KINDS[s.kind].label : s.kind) + '</div>' +
          '<div class="sleep-times">' + esc(fmtTime(s.start)) + ' → ' + esc(fmtTime(s.end)) + '</div>' +
          (s.note ? '<div class="sleep-kind">' + esc(s.note) + '</div>' : '') +
          '</div><div class="sleep-dur">' + esc(fmtDur(minutesBetween(s.start, s.end))) + '</div></a>';
      });
      byDay[day].watch.sort(function (a, b) { return b.end - a.end; }).forEach(function (w) { html += watchCard(w); });
      (byDay[day].dreams || []).forEach(function (d) {
        html += '<a class="card dream-link" href="#/dream/' + encodeURIComponent(d.id) + '"><span class="sleep-kind">💭 Dream' + (d.lucid ? ' · lucid' : '') + '</span>' +
          '<span class="dream-link-title">' + esc(d.title || autoTitle(d.text) || 'Untitled dream') + '</span></a>';
      });
    });
    if (!all.length && !open && !sessions.length) {
      html += '<p class="hint" style="text-align:center">Tap <strong>Going to bed</strong> when you get into bed, and <strong>Got up</strong> in the morning. You can fix the times later if you forget.</p>';
    }
    app.innerHTML = html;

    var bed = document.getElementById('bed'); if (bed) bed.addEventListener('click', startNight);
    var up = document.getElementById('up'); if (up) up.addEventListener('click', endNight);
    var cancel = document.getElementById('cancelNight');
    if (cancel) {
      var armed = false;
      cancel.addEventListener('click', function () {
        if (!armed) { armed = true; cancel.textContent = 'Tap again to cancel'; setTimeout(function () { armed = false; cancel.textContent = 'Cancel'; }, 3500); return; }
        deleteSleep(open.id); toast('Bedtime cancelled'); renderSleep();
      });
    }
    if (open) {
      sleepTimer = setInterval(function () {
        var el = document.getElementById('elapsed');
        if (el) el.textContent = agoText(open.start);
      }, 30000);
    }
  }

  // Average clock time for bedtimes, treating times after noon as "the evening before"
  function avgClock(isos) {
    var mins = isos.map(function (iso) {
      var d = new Date(iso); var m = d.getHours() * 60 + d.getMinutes();
      return m < 12 * 60 ? m + 24 * 60 : m;
    });
    var avg = Math.round(mins.reduce(function (a, b) { return a + b; }, 0) / mins.length) % (24 * 60);
    var d = new Date(); d.setHours(Math.floor(avg / 60), avg % 60, 0, 0);
    return esc(d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }));
  }

  function renderSleepForm(existing, kind) {
    var isNew = !existing;
    var now = new Date();
    var s;
    if (existing) s = JSON.parse(JSON.stringify(existing));
    else {
      kind = KINDS[kind] ? kind : 'nap';
      var start = new Date(now), end = new Date(now);
      if (kind === 'night') {
        start.setDate(start.getDate() - 1); start.setHours(23, 0, 0, 0);
        end.setHours(7, 0, 0, 0); if (end > now) { start.setDate(start.getDate() - 1); end.setDate(end.getDate() - 1); }
      } else {
        start.setTime(now.getTime() - 60 * 60000); start.setSeconds(0, 0); end.setSeconds(0, 0);
      }
      s = { id: uid(), kind: kind, start: start.toISOString(), end: end.toISOString(), note: '' };
    }
    var isOpen = !isNew && !s.end;
    document.title = (isNew ? 'Add sleep' : 'Edit sleep') + ' · Sleep Journal';

    app.innerHTML =
      '<a class="back" href="#/sleep">‹ Sleep</a>' +
      '<h1 class="page-title">' + (isNew ? 'Add sleep' : isOpen ? 'Fix bedtime' : 'Edit sleep') + '</h1>' +
      '<form id="sf" novalidate>' +
        (isOpen ? '' : '<div class="field"><span class="label" id="kindL">What kind?</span><div class="kind-pick" role="group" aria-labelledby="kindL">' +
          Object.keys(KINDS).map(function (k) { return '<button type="button" data-kind="' + k + '">' + esc(KINDS[k].label) + '</button>'; }).join('') +
        '</div><p class="hint" id="kindHint"></p></div>') +
        '<div class="row">' +
          '<div class="field"><label for="st">' + (isOpen ? 'Went to bed' : 'From') + '</label><input id="st" type="datetime-local" value="' + esc(toLocalInput(s.start)) + '"></div>' +
          (isOpen ? '' : '<div class="field"><label for="en">To</label><input id="en" type="datetime-local" value="' + esc(toLocalInput(s.end)) + '"></div>') +
        '</div>' +
        (isOpen ? '' : '<p class="hint" id="durHint" style="margin-top:-6px;margin-bottom:16px"></p>') +
        '<div class="field"><label for="note">Note <span style="font-weight:400">(optional)</span></label>' +
          '<textarea id="note" class="short" placeholder="Woke up at 3am, took a while to fall back asleep…">' + esc(s.note || '') + '</textarea></div>' +
        '<div class="actions"><button type="submit" class="btn primary">Save</button>' +
          (isNew ? '' : '<button type="button" class="btn danger" id="sdel">Delete</button>') + '</div>' +
      '</form>';

    var stEl = document.getElementById('st'), enEl = document.getElementById('en');
    var durHint = document.getElementById('durHint'), kindHint = document.getElementById('kindHint');
    var hints = {
      night: 'From getting into bed to getting up.',
      nap: 'A daytime nap.',
      missed: 'Sleep your Apple Watch did not record, e.g. you took it off to charge.'
    };
    function syncKind() {
      app.querySelectorAll('[data-kind]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.kind === s.kind)); });
      if (kindHint) kindHint.textContent = hints[s.kind] || '';
    }
    function syncDur() {
      if (!durHint) return;
      var a = fromLocalInput(stEl.value), b = fromLocalInput(enEl.value);
      durHint.textContent = a && b && b > a ? 'Duration: ' + fmtDur(minutesBetween(a, b)) : '';
    }
    app.querySelectorAll('[data-kind]').forEach(function (b) { b.addEventListener('click', function () { s.kind = b.dataset.kind; syncKind(); }); });
    stEl.addEventListener('input', syncDur); if (enEl) enEl.addEventListener('input', syncDur);
    syncKind(); syncDur();

    document.getElementById('sf').addEventListener('submit', function (e) {
      e.preventDefault();
      var start = fromLocalInput(stEl.value);
      var end = enEl ? fromLocalInput(enEl.value) : null;
      if (!start) { toast('Please enter a start time'); return; }
      if (!isOpen) {
        if (!end) { toast('Please enter an end time'); return; }
        if (end <= start) { toast('The end time must be after the start'); return; }
        if (minutesBetween(start, end) > 24 * 60) { toast('That is longer than 24 hours. Check the dates.'); return; }
      } else if (new Date(start) > new Date()) { toast('Bedtime can’t be in the future'); return; }
      var stamp = new Date().toISOString();
      s.start = start; s.end = isOpen ? null : end;
      s.note = document.getElementById('note').value.trim();
      if (!s.createdAt) s.createdAt = stamp;
      s.updatedAt = stamp;
      if (upsertSleep(s)) { toast('Saved'); location.hash = '#/sleep'; }
    });
    var del = document.getElementById('sdel');
    if (del) {
      var armed = false;
      del.addEventListener('click', function () {
        if (!armed) { armed = true; del.textContent = 'Tap again to delete'; setTimeout(function () { armed = false; del.textContent = 'Delete'; }, 3500); return; }
        deleteSleep(s.id); toast('Deleted'); location.hash = '#/sleep';
      });
    }
  }

  /* ---------- Apple Watch sleep (from Apple Health via a Shortcut) ---------- */
  var HEALTH_KEY = 'dj.health.v1';
  var STAGE_LABELS = { deep: 'Deep', core: 'Core', rem: 'REM', asleep: 'Asleep', awake: 'Awake', inbed: 'In bed' };
  var HK_ENUM = ['inbed', 'asleep', 'awake', 'core', 'deep', 'rem']; // HealthKit's numeric sleep values

  function loadHealth() { var h = readJSON(HEALTH_KEY, []); return Array.isArray(h) ? h : []; }
  function saveHealth(list) { return writeJSON(HEALTH_KEY, list); }
  function healthKey(x) { return x.start + '|' + x.end + '|' + x.stage + '|' + (x.source || ''); }

  function classifyStage(v) {
    v = String(v == null ? '' : v).trim().toLowerCase();
    if (/^\d+$/.test(v)) return HK_ENUM[+v] || null;
    if (v.indexOf('bed') >= 0) return 'inbed';
    if (v.indexOf('awake') >= 0) return 'awake';
    if (v.indexOf('deep') >= 0) return 'deep';
    if (/\brem\b/.test(v)) return 'rem';
    if (v.indexOf('core') >= 0 || v.indexOf('light') >= 0) return 'core';
    if (v.indexOf('sleep') >= 0 || v.indexOf('unspecified') >= 0) return 'asleep';
    return null;
  }

  // Accepts ISO 8601 ("2026-12-03T23:41:00-05:00", "2026-12-03 23:41:00 -0500")
  // and common written dates ("Dec 3, 2026 at 11:41 PM", "3 Dec 2026 at 23:41", "12/3/2026, 11:41 PM").
  function parseLooseDate(str) {
    var s = String(str || '').trim();
    if (!s) return null;
    var m = s.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})?$/i);
    if (m) {
      var tz = m[7] ? m[7].toUpperCase() : '';
      if (tz && tz !== 'Z' && tz.indexOf(':') < 0) tz = tz.slice(0, 3) + ':' + tz.slice(3);
      var d = new Date(m[1] + '-' + m[2] + '-' + m[3] + 'T' + m[4] + ':' + m[5] + ':' + (m[6] || '00') + tz);
      return isNaN(d) ? null : d;
    }
    var t = s.replace(/ | /g, ' ').replace(/\bat\b/i, ' ').replace(/,/g, ' ').replace(/\s+/g, ' ');
    var tm = t.match(/(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?\s*([ap])\.?\s?m\.?/i) || t.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
    if (!tm) return null;
    var h = +tm[1], mi = +tm[2], se = +(tm[3] || 0);
    if (tm[4]) { var pm = tm[4].toLowerCase() === 'p'; if (h === 12) h = pm ? 12 : 0; else if (pm) h += 12; }
    var rest = t.replace(tm[0], ' ');
    var months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
    var mon = -1;
    (rest.match(/[a-z]+/gi) || []).forEach(function (w) { var i = months.indexOf(w.slice(0, 3).toLowerCase()); if (i >= 0 && mon < 0) mon = i; });
    var nums = (rest.match(/\d+/g) || []).map(Number);
    var y, mo, da;
    if (mon >= 0) {
      mo = mon;
      y = nums.filter(function (n) { return n > 31; })[0];
      da = nums.filter(function (n) { return n >= 1 && n <= 31; })[0];
      if (y == null) y = new Date().getFullYear();
    } else if (nums.length >= 3) {
      if (nums[0] > 31) { y = nums[0]; mo = nums[1] - 1; da = nums[2]; }
      else { mo = nums[0] - 1; da = nums[1]; y = nums[2]; }
    } else return null;
    if (y < 100) y += 2000;
    var out = new Date(y, mo, da, h, mi, se);
    return isNaN(out) || da == null ? null : out;
  }

  // One sample per line: start | end | value | source (source optional)
  function parseHealthText(text) {
    var samples = [], bad = [], values = {};
    String(text || '').split(/\r?\n/).forEach(function (line) {
      line = line.trim();
      if (!line || line.indexOf('|') < 0) return;
      var p = line.split('|').map(function (x) { return x.trim(); });
      var a = parseLooseDate(p[0]), b = parseLooseDate(p[1]), stage = classifyStage(p[2]);
      if (p[2]) values[p[2]] = true;
      if (!a || !b || !stage || b <= a || (b - a) > 24 * 3600e3) { bad.push(line); return; }
      samples.push({ start: a.toISOString(), end: b.toISOString(), stage: stage, source: (p[3] || '').slice(0, 80) });
    });
    return { samples: samples, bad: bad, values: Object.keys(values) };
  }

  function mergeHealth(incoming) {
    var list = loadHealth(), seen = {}, added = 0;
    list.forEach(function (x) { seen[healthKey(x)] = true; });
    (incoming || []).forEach(function (raw) {
      if (!raw || isNaN(new Date(raw.start)) || isNaN(new Date(raw.end)) || !STAGE_LABELS[raw.stage]) return;
      var x = { start: new Date(raw.start).toISOString(), end: new Date(raw.end).toISOString(), stage: raw.stage, source: String(raw.source || '') };
      var k = healthKey(x);
      if (!seen[k]) { seen[k] = true; list.push(x); added++; }
    });
    saveHealth(list);
    return { added: added };
  }

  function unionMinutes(segs) {
    var iv = segs.map(function (g) { return [g.a, g.b]; }).sort(function (x, y) { return x[0] - y[0]; });
    var total = 0, cs = null, ce = null;
    iv.forEach(function (r) {
      if (ce == null || r[0] > ce) { if (ce != null) total += ce - cs; cs = r[0]; ce = r[1]; }
      else if (r[1] > ce) ce = r[1];
    });
    if (ce != null) total += ce - cs;
    return Math.round(total / 60000);
  }

  // Groups samples into sleep sessions (gaps under 90 minutes join a session)
  function watchSessions() {
    var all = loadHealth();
    var hasWatch = all.some(function (x) { return /watch/i.test(x.source); });
    var segs = all.filter(function (x) { return x.stage !== 'inbed' && (!hasWatch || /watch/i.test(x.source)); })
      .map(function (x) { return { a: +new Date(x.start), b: +new Date(x.end), stage: x.stage }; })
      .sort(function (x, y) { return x.a - y.a; });
    var groups = [], cur = null;
    segs.forEach(function (g) {
      if (cur && g.a - cur.b <= 90 * 60000) { cur.segs.push(g); cur.b = Math.max(cur.b, g.b); }
      else { cur = { a: g.a, b: g.b, segs: [g] }; groups.push(cur); }
    });
    return groups.map(function (gr) {
      var sleepSegs = gr.segs.filter(function (g) { return g.stage !== 'awake'; });
      if (!sleepSegs.length) return null;
      var start = Math.min.apply(null, sleepSegs.map(function (g) { return g.a; }));
      var end = Math.max.apply(null, sleepSegs.map(function (g) { return g.b; }));
      var stages = {};
      ['deep', 'core', 'rem', 'awake'].forEach(function (k) {
        var m = unionMinutes(gr.segs.filter(function (g) { return g.stage === k; }));
        if (m) stages[k] = m;
      });
      return { start: start, end: end, day: isoDay(new Date(end)), asleep: unionMinutes(sleepSegs), stages: stages };
    }).filter(Boolean);
  }

  // Minutes from tapping "Going to bed" to the watch's first sleep. Null when the two don't line up.
  function fallAsleepMin(night, w) {
    var m = Math.round((w.start - new Date(night.start)) / 60000);
    if (m < -15 || m > 180) return null;
    return Math.max(0, m);
  }

  function stageBar(w) {
    var keys = ['deep', 'core', 'rem', 'awake'].filter(function (k) { return w.stages[k]; });
    var total = keys.reduce(function (t, k) { return t + w.stages[k]; }, 0);
    if (!total) return '';
    return '<div class="stagebar" aria-hidden="true">' + keys.map(function (k) {
      return '<span class="st-' + k + '" style="width:' + (100 * w.stages[k] / total).toFixed(1) + '%"></span>';
    }).join('') + '</div><div class="stage-legend">' + keys.map(function (k) {
      return '<span><i class="dot st-' + k + '"></i>' + STAGE_LABELS[k] + ' ' + esc(fmtDur(w.stages[k])) + '</span>';
    }).join('') + '</div>';
  }

  // One card for a night: your bed/wake log together with the watch's sleep
  function nightCard(n, w) {
    var inBed = minutesBetween(n.start, n.end);
    var lat = fallAsleepMin(n, w);
    var eff = inBed > 0 ? Math.min(100, Math.round(100 * w.asleep / inBed)) : null;
    return '<a class="card night-card" href="#/sleep/edit/' + encodeURIComponent(n.id) + '">' +
      '<div class="sleep-row"><div><div class="sleep-kind">Night</div>' +
      '<div class="sleep-times">' + esc(fmtTime(n.start)) + ' → ' + esc(fmtTime(n.end)) + '</div></div>' +
      '<div class="sleep-dur">' + esc(fmtDur(w.asleep)) + '<div class="sleep-kind" style="text-align:right">asleep</div></div></div>' +
      '<div class="night-stats">' +
        '<span><b>' + esc(fmtDur(inBed)) + '</b> in bed</span>' +
        (lat != null ? '<span><b>' + esc(fmtDur(lat)) + '</b> to fall asleep</span>' : '') +
        (eff != null ? '<span><b>' + eff + '%</b> of time in bed asleep</span>' : '') +
      '</div>' +
      stageBar(w) +
      (n.note ? '<div class="sleep-kind" style="margin-top:6px">' + esc(n.note) + '</div>' : '') +
      '</a>';
  }

  function watchCard(w) {
    return '<div class="card watch-card"><div class="sleep-row"><div>' +
      '<div class="sleep-kind">⌚ Apple Watch' + (w.asleep < 180 ? ' · nap' : '') + '</div>' +
      '<div class="sleep-times">' + esc(fmtTime(w.start)) + ' → ' + esc(fmtTime(w.end)) + '</div></div>' +
      '<div class="sleep-dur">' + esc(fmtDur(w.asleep)) + '<div class="sleep-kind" style="text-align:right">asleep</div></div></div>' +
      stageBar(w) + '</div>';
  }

  function renderHealth() {
    document.title = 'Apple Watch sleep · Sleep Journal';
    var meta = getMeta();
    var count = loadHealth().length;
    var nightsCount = watchSessions().length;
    app.innerHTML =
      '<a class="back" href="#/sleep">‹ Sleep</a>' +
      '<h1 class="page-title">Apple Watch sleep</h1>' +
      '<section class="panel"><h2>Import</h2>' +
        '<p>On your iPhone, run the <strong>Copy Sleep for Journal</strong> shortcut, then come back here and tap Paste.</p>' +
        '<div class="actions"><button class="btn primary" id="hpaste">Paste from Shortcut</button></div>' +
        '<details id="hmanual" style="margin-top:12px"><summary class="hint" style="cursor:pointer">Or paste it in by hand</summary>' +
          '<div class="field" style="margin-top:8px"><textarea id="htext" class="short" placeholder="2026-12-03T23:41:00-05:00|2026-12-04T00:12:00-05:00|Core|Apple Watch"></textarea></div>' +
          '<button class="btn" id="himport">Import pasted text</button></details>' +
        '<div id="hresult"></div>' +
        '<p class="hint" style="margin-top:12px">' + (count ? count + ' samples stored, ' + nightsCount + ' sleep sessions. Last import: ' + esc(meta.lastHealthImport ? new Date(meta.lastHealthImport).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'never') + '.' : 'No watch data yet.') + '</p>' +
      '</section>' +
      '<section class="panel"><h2>Set up the Shortcut (once, on your iPhone)</h2>' +
        '<ol class="steps">' +
          '<li>Open the <strong>Shortcuts</strong> app, tap <strong>+</strong>, and name the new shortcut <strong>Copy Sleep for Journal</strong>.</li>' +
          '<li>Add the action <strong>Find Health Samples</strong>. Set the type to <strong>Sleep Analysis</strong>. Tap <strong>Add Filter</strong> and set it to <strong>Start Date</strong> · <strong>is in the last</strong> · <strong>7 days</strong>.</li>' +
          '<li>Add <strong>Repeat with Each</strong>. It should say “Repeat with each item in Health Samples”.</li>' +
          '<li>Inside the repeat, add a <strong>Text</strong> action. In the text box, insert the <strong>Repeat Item</strong> variable and tap it to choose <strong>Start Date</strong>. Type a <code>|</code>, then insert Repeat Item again as <strong>End Date</strong>, another <code>|</code>, Repeat Item as <strong>Value</strong>, another <code>|</code>, and Repeat Item as <strong>Source</strong>. Skip Source if it isn’t offered.</li>' +
          '<li>Tap the Start Date variable, set <strong>Date Format</strong> to <strong>ISO 8601</strong>, and turn on including the time. Do the same for End Date. (If you can’t find this, skip it: the app also reads normal dates.)</li>' +
          '<li>Below <strong>End Repeat</strong>, add <strong>Combine Text</strong>, set to combine <strong>Repeat Results</strong> with <strong>New Lines</strong>.</li>' +
          '<li>Add <strong>Copy to Clipboard</strong>. Optionally add <strong>Show Notification</strong> saying “Sleep copied”.</li>' +
          '<li>Run it once. Allow it to read your sleep data when asked.</li>' +
        '</ol>' +
        '<p class="hint" style="margin-top:10px">Each line it copies should look like <code>2026-12-03T23:41:00-05:00|2026-12-04T00:12:00-05:00|Core|Apple Watch</code>.</p>' +
        '<p class="hint">Tip: add the shortcut to your home screen next to Sleep Journal, or make an Automation in Shortcuts (e.g. “When my wake-up alarm is stopped”) so it runs every morning.</p>' +
      '</section>' +
      (count ? '<section class="panel"><h2>Remove watch data</h2><p>Deletes the imported Apple Watch samples from this device. Your own logs and dreams are kept.</p><button class="btn danger" id="hclear">Delete watch data</button></section>' : '');

    function runImport(text) {
      var res = parseHealthText(text);
      var out = document.getElementById('hresult');
      if (!res.samples.length) {
        out.innerHTML = '<p class="hint" style="color:var(--danger)">' + (res.bad.length
          ? 'None of the ' + res.bad.length + ' lines could be read. First line: <code>' + esc(res.bad[0].slice(0, 160)) + '</code>. Send that to Claude to fix the format.'
          : 'The clipboard doesn’t contain sleep data. Run the shortcut first, then tap Paste.') + '</p>';
        return;
      }
      var r = mergeHealth(res.samples);
      setMeta({ lastHealthImport: new Date().toISOString() });
      renderHealth();
      document.getElementById('hresult').innerHTML =
        '<p class="hint" style="color:var(--text)">Imported ' + r.added + ' new samples (' + (res.samples.length - r.added) + ' already here). <a href="#/sleep">See your sleep ›</a></p>' +
        (res.bad.length ? '<p class="hint">' + res.bad.length + ' line(s) couldn’t be read, e.g. <code>' + esc(res.bad[0].slice(0, 160)) + '</code></p>' : '');
      toast('Imported ' + r.added + ' new samples');
    }
    document.getElementById('hpaste').addEventListener('click', function () {
      if (!navigator.clipboard || !navigator.clipboard.readText) { document.getElementById('hmanual').open = true; toast('Paste the text into the box below'); return; }
      navigator.clipboard.readText().then(runImport).catch(function () {
        document.getElementById('hmanual').open = true;
        toast('Couldn’t read the clipboard. Paste into the box below.');
      });
    });
    document.getElementById('himport').addEventListener('click', function () { runImport(document.getElementById('htext').value); });
    var clr = document.getElementById('hclear');
    if (clr) {
      var armed = false;
      clr.addEventListener('click', function () {
        if (!armed) { armed = true; clr.textContent = 'Tap again to delete'; setTimeout(function () { armed = false; clr.textContent = 'Delete watch data'; }, 3500); return; }
        saveHealth([]); toast('Watch data deleted'); renderHealth();
      });
    }
  }

  /* ---------- Settings / backup ---------- */
  function renderSettings() {
    document.title = 'Settings · Sleep Journal';
    var dreams = loadDreams();
    var meta = getMeta();
    var last = meta.lastExport ? new Date(meta.lastExport).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : 'never';
    var standalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone;

    app.innerHTML =
      '<a class="back" href="#/">‹ All dreams</a>' +
      '<h1 class="page-title">Backup &amp; settings</h1>' +
      '<section class="panel"><h2>Back up or move your data</h2>' +
        '<p>Your ' + dreams.length + (dreams.length === 1 ? ' dream' : ' dreams') + ' and ' + loadSleep().length + ' sleep records are stored only on this device. Last backup: <strong>' + esc(last) + '</strong>.</p>' +
        '<p>Export saves a file you can keep in iCloud Drive or email to yourself. Import it on your laptop (or another phone) to copy everything over. Importing merges: nothing already on the device is lost.</p>' +
        '<div class="actions"><button class="btn primary" id="exp">Export backup</button><button class="btn" id="imp">Import backup</button></div>' +
      '</section>' +
      (standalone ? '' :
      '<section class="panel"><h2>Add to your iPhone home screen</h2>' +
        '<p>This makes it open like an app and keeps your data safer. Safari can clear storage for websites you have not visited in a while, but not for apps on the home screen.</p>' +
        '<ol><li>Open this page in Safari.</li><li>Tap the Share button.</li><li>Choose <strong>Add to Home Screen</strong>.</li></ol>' +
      '</section>') +
      '<section class="panel"><h2>About</h2><p>Sleep Journal works offline and has no account or server. Nothing you write leaves this device unless you export it.</p></section>';

    document.getElementById('exp').addEventListener('click', exportData);
    document.getElementById('imp').addEventListener('click', function () { importInput.value = ''; importInput.click(); });
  }

  function exportData() {
    var payload = { app: 'sleep-journal', version: 2, exportedAt: new Date().toISOString(), dreams: sortDreams(loadDreams()), sleep: sortSleep(loadSleep()), health: loadHealth() };
    var json = JSON.stringify(payload, null, 2);
    var name = 'sleep-journal-' + todayISO() + '.json';
    var blob = new Blob([json], { type: 'application/json' });
    var done = function () { setMeta({ lastExport: new Date().toISOString() }); if (location.hash === '#/settings') renderSettings(); };

    // On iPhone the share sheet is the friendliest way to save to Files or send to yourself
    try {
      var file = new File([blob], name, { type: 'application/json' });
      if (navigator.canShare && navigator.canShare({ files: [file] }) && /iPhone|iPad|Android/i.test(navigator.userAgent)) {
        navigator.share({ files: [file], title: 'Sleep Journal backup' }).then(done).catch(function () {});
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
        var incomingSleep = Array.isArray(data) ? [] : data.sleep;
        if (!Array.isArray(incoming) && !Array.isArray(incomingSleep)) throw new Error('bad');
        var r1 = mergeDreams(incoming || []);
        var r2 = mergeSleep(incomingSleep || []);
        var r3 = Array.isArray(data.health) ? mergeHealth(data.health) : { added: 0 };
        toast('Imported ' + (r1.added + r2.added) + ' new, ' + (r1.updated + r2.updated) + ' updated' + (r3.added ? ', plus ' + r3.added + ' watch samples' : ''));
        if (location.hash === '#/settings') renderSettings();
      } catch (e) {
        toast('That file is not a Sleep Journal backup');
      }
    };
    reader.readAsText(file);
  });

  function mergeSleep(incoming) {
    var list = loadSleep();
    var byId = {};
    list.forEach(function (x, i) { byId[x.id] = i; });
    var added = 0, updated = 0;
    incoming.forEach(function (raw) {
      if (!raw || typeof raw !== 'object' || !raw.id || isNaN(new Date(raw.start))) return;
      var x = {
        id: String(raw.id),
        kind: KINDS[raw.kind] ? raw.kind : 'night',
        start: new Date(raw.start).toISOString(),
        end: raw.end && !isNaN(new Date(raw.end)) ? new Date(raw.end).toISOString() : null,
        note: String(raw.note || ''),
        createdAt: raw.createdAt || new Date().toISOString(),
        updatedAt: raw.updatedAt || raw.createdAt || new Date().toISOString()
      };
      // Never import a second open "in bed" session
      if (!x.end && openNight() && !(x.id in byId)) return;
      if (x.id in byId) {
        if ((x.updatedAt || '') > (list[byId[x.id]].updatedAt || '')) { list[byId[x.id]] = x; updated++; }
      } else { byId[x.id] = list.length; list.push(x); added++; }
    });
    saveSleep(list);
    return { added: added, updated: updated };
  }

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
    window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(function () {}); });
    // When a new version takes over, reload once so the page never mixes old and new files
    var hadController = !!navigator.serviceWorker.controller, reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (hadController && !reloaded) { reloaded = true; location.reload(); }
    });
  }
  route();
})();
