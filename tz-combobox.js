'use strict';

// ══════════════════════════════════════════════════════════════════════════════
//  Searchable timezone combobox
//  Each .tz-combo wraps a text input + listbox and drives a hidden <select>
//  (data-select="tz1"). The <select> stays the source of truth: calculate()
//  and map.js read and write it exactly as before. Picking an option here sets
//  select.value and fires 'change'; code that sets the <select> directly calls
//  refreshTZCombo(id) so the visible text follows.
//  Loaded after app.js (uses getUTCOffsetMinutes) and before map.js.
// ══════════════════════════════════════════════════════════════════════════════

const DEFAULT_SEARCH_PLACEHOLDER = 'Search timezones\u2026';

function tzDisplayName(tz) {
  return tz.replace(/_/g, ' ');
}

function tzOffsetLabel(tz) {
  const m = getUTCOffsetMinutes(tz);
  const a = Math.abs(m);
  return `UTC${m >= 0 ? '+' : '-'}${Math.floor(a / 60)}${a % 60 ? ':' + String(a % 60).padStart(2, '0') : ''}`;
}

// ── Search ranking ────────────────────────────────────────────────────────────

// Zones people look up most: major business and population centres. They rank
// above lesser-known zones that match the same way ("chi" → Chicago before Chita).
// Listed by current IANA name; aliases the browser uses ("Asia/Calcutta") are
// resolved through Intl, so either spelling matches.
const POPULAR_TZ = [
  'America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles',
  'America/Phoenix', 'America/Anchorage', 'Pacific/Honolulu', 'America/Toronto',
  'America/Vancouver', 'America/Mexico_City', 'America/Sao_Paulo',
  'America/Argentina/Buenos_Aires', 'America/Bogota', 'America/Lima', 'America/Santiago',
  'Europe/London', 'Europe/Dublin', 'Europe/Paris', 'Europe/Berlin', 'Europe/Madrid',
  'Europe/Rome', 'Europe/Amsterdam', 'Europe/Zurich', 'Europe/Stockholm',
  'Europe/Istanbul', 'Europe/Moscow', 'Africa/Cairo', 'Africa/Johannesburg',
  'Africa/Lagos', 'Africa/Nairobi', 'Asia/Dubai', 'Asia/Kolkata', 'Asia/Singapore',
  'Asia/Hong_Kong', 'Asia/Shanghai', 'Asia/Tokyo', 'Asia/Seoul', 'Asia/Jakarta',
  'Asia/Bangkok', 'Asia/Manila', 'Australia/Sydney', 'Australia/Melbourne',
  'Australia/Brisbane', 'Australia/Perth', 'Pacific/Auckland',
];

function resolveTZName(tz) {
  try { return new Intl.DateTimeFormat('en-US', { timeZone: tz }).resolvedOptions().timeZone; }
  catch (e) { return tz; }
}

const _popularTZ = new Set(POPULAR_TZ.map(resolveTZName));

// Returns a score for how well an entry matches the typed `query` (already
// normalised like entry.key: lower-case, "_" and "/" as spaces): 0 = hide,
// higher = listed first. Equal scores keep the alphabetical order of the <select>.
//
// The whole part picks the tier, so a popular zone never jumps a tier. Within
// a tier, half the fraction is how much of the matched name the query covers
// ("lon" is half of "london", a quarter of "longyearbyen") and the other half
// is the popularity boost. An exact city name sits above everything.

function scoreTZMatch(entry, query) {
  const { key, city, offsetKey, popular } = entry;
  const withinTier = coverage => (coverage + (popular ? 1 : 0)) / 2;

  if (city === query)         return 5;                                         // "chita" → Chita
  if (city.startsWith(query)) return 4 + withinTier(query.length / city.length); // "chi" → Chicago
  const word = key.split(' ').find(w => w.startsWith(query));
  if (word)                   return 3 + withinTier(query.length / word.length); // "ame" → America/…
  if (key.includes(query))    return 2 + withinTier(0);                          // "ork" → New York
  if (offsetKey.startsWith(query)) return 1 + withinTier(0);                     // "utc+5:30" → Kolkata
  return 0;
}

function normalizeQuery(s) {
  return s.toLowerCase().replace(/[_/]/g, ' ').replace(/\s+/g, ' ').trim();
}

// ── Combobox ──────────────────────────────────────────────────────────────────

const _combos = new Map();   // select id → combo controller

function initTZCombo(root) {
  const select = document.getElementById(root.dataset.select);
  const input  = root.querySelector('.tz-combo-input');
  const list   = root.querySelector('.tz-combo-list');
  if (!select || !input || !list) return;

  let entries  = [];   // [{ value, name, key, offset }] built from select's options
  let shown    = [];   // entries currently listed
  let activeIx = -1;
  let builtFor = -1;   // select.options.length when entries were last built

  function buildEntries() {
    builtFor = select.options.length;
    entries = [...select.options]
      .filter(o => o.value)
      .map(o => {
        const offset = tzOffsetLabel(o.value);
        return { value: o.value, name: tzDisplayName(o.value), key: normalizeQuery(o.value),
                 city: normalizeQuery(o.value.split('/').pop()),   // "new york", not "york"
                 offset, offsetKey: offset.toLowerCase(),
                 popular: _popularTZ.has(resolveTZName(o.value)) };
      });
  }

  // Show the current <select> value (or its placeholder) in the input.
  function refresh() {
    const opt = select.selectedOptions[0];
    if (opt && opt.value) {
      input.value       = tzDisplayName(opt.value);
      input.placeholder = DEFAULT_SEARCH_PLACEHOLDER;
    } else {
      input.value       = '';
      input.placeholder = opt ? opt.textContent : DEFAULT_SEARCH_PLACEHOLDER;
    }
  }

  function render(query) {
    if (builtFor !== select.options.length) buildEntries();
    const q = normalizeQuery(query);
    if (!q) {
      shown = entries;
    } else {
      shown = entries
        .map((e, i) => ({ e, i, s: scoreTZMatch(e, q) }))
        .filter(r => r.s > 0)
        .sort((a, b) => b.s - a.s || a.i - b.i)
        .map(r => r.e);
    }

    const frag = document.createDocumentFragment();
    shown.forEach((e, i) => {
      const li = document.createElement('li');
      li.className = 'tz-combo-option';
      li.id = `${list.id}-${i}`;
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', String(e.value === select.value));
      li.dataset.value = e.value;
      li.innerHTML = '<span class="tz-name"></span><span class="tz-off"></span>';
      li.firstChild.textContent = e.name;
      li.lastChild.textContent  = e.offset;
      frag.appendChild(li);
    });
    if (!shown.length) {
      const li = document.createElement('li');
      li.className = 'tz-combo-empty';
      li.textContent = 'No matching timezones';
      frag.appendChild(li);
    }
    list.replaceChildren(frag);

    // With no query, start on the current selection; otherwise on the best match.
    const cur = shown.findIndex(e => e.value === select.value);
    setActive(q ? (shown.length ? 0 : -1) : cur, true);
  }

  function setActive(ix, center) {
    const prev = list.querySelector('.tz-combo-option.active');
    if (prev) prev.classList.remove('active');
    activeIx = ix;
    const li = ix >= 0 ? list.children[ix] : null;
    if (li) {
      li.classList.add('active');
      input.setAttribute('aria-activedescendant', li.id);
      if (center) list.scrollTop = li.offsetTop - list.clientHeight / 2 + li.offsetHeight / 2;
      else        li.scrollIntoView({ block: 'nearest' });
    } else {
      input.removeAttribute('aria-activedescendant');
    }
  }

  function open() {
    if (!list.classList.contains('hidden')) return;
    list.classList.remove('hidden');
    input.setAttribute('aria-expanded', 'true');
    render('');
  }

  function close() {
    list.classList.add('hidden');
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    activeIx = -1;
    refresh();
  }

  function choose(value) {
    const changed = value !== select.value;
    select.value = value;
    close();
    if (changed) select.dispatchEvent(new Event('change', { bubbles: true }));
  }

  // Select all on focus so typing replaces the current name. A click-focus is
  // followed by a mouseup that would collapse that selection, so swallow it.
  let swallowMouseUp = false;
  input.addEventListener('mousedown', () => { swallowMouseUp = document.activeElement !== input; });
  input.addEventListener('mouseup', evt => { if (swallowMouseUp) { evt.preventDefault(); swallowMouseUp = false; } });
  input.addEventListener('focus', () => { open(); input.select(); });
  input.addEventListener('click', open);
  input.addEventListener('input', () => {
    if (list.classList.contains('hidden')) {
      list.classList.remove('hidden');
      input.setAttribute('aria-expanded', 'true');
    }
    render(input.value);
  });
  input.addEventListener('blur', close);

  input.addEventListener('keydown', evt => {
    const isOpen = !list.classList.contains('hidden');
    switch (evt.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        evt.preventDefault();
        if (!isOpen) { open(); return; }
        if (!shown.length) return;
        const step = evt.key === 'ArrowDown' ? 1 : -1;
        const next = activeIx < 0 ? 0 : Math.min(shown.length - 1, Math.max(0, activeIx + step));
        setActive(next, false);
        break;
      }
      case 'Enter':
        if (isOpen && activeIx >= 0 && shown[activeIx]) {
          evt.preventDefault();
          choose(shown[activeIx].value);
        }
        break;
      case 'Escape':
        if (isOpen) { evt.preventDefault(); close(); input.select(); }
        break;
    }
  });

  // mousedown (not click) so the input does not blur and close the list first
  list.addEventListener('mousedown', evt => {
    evt.preventDefault();
    const li = evt.target.closest('.tz-combo-option');
    if (li) choose(li.dataset.value);
  });
  list.addEventListener('mousemove', evt => {
    const li = evt.target.closest('.tz-combo-option');
    if (!li) return;
    const ix = [...list.children].indexOf(li);
    if (ix !== activeIx) setActive(ix, false);
  });

  _combos.set(select.id, { refresh });
  refresh();
}

// Re-sync a combobox's visible text after its <select> was changed in code.
function refreshTZCombo(selectId) {
  const c = _combos.get(selectId);
  if (c) c.refresh();
}

// Runs after app.js's DOMContentLoaded handler has populated the <select>s.
document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('.tz-combo').forEach(initTZCombo);
});
