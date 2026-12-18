'use strict';

// ══════════════════════════════════════════════════════════════════════════════
//  World-map timezone picker — timezone-boundary-builder edition
//  Data: timezone-map.json (local TopoJSON simplified from 2025c release data)
//  One SVG <path data-tz="…"> per timezone polygon; hover intensifies colour
//  and shows a tooltip; click selects the timezone.
//  Loaded after app.js — uses getUTCOffsetMinutes() and calculate() from there —
//  and after tz-combobox.js (refreshTZCombo).
// ══════════════════════════════════════════════════════════════════════════════

const MAP_W = 900;
const MAP_H = 450;

// ── D3 projection (Natural Earth) ─────────────────────────────────────────────
// Rotated -15° so 15°E is centred: UTC-11 sits at the left edge, UTC+13 right.

let _projection = null;
let _path       = null;

function getProjection() {
  if (_projection) return _projection;
  _projection = d3.geoNaturalEarth1()
    .rotate([-15, 0])
    .fitExtent([[0, 0], [MAP_W, MAP_H]], { type: 'Sphere' });
  _path = d3.geoPath(_projection).digits(0); // integer coords → compact SVG
  return _projection;
}

function getPath() {
  getProjection();
  return _path;
}

// ── Timezone colour helpers ───────────────────────────────────────────────────
// UTC offset −12 … +14 is mapped to hue 20°…320° (300° arc, no full loop).
// Pale = very low saturation; hover = vivid but not harsh.

function tzOffsetHue(tz) {
  const m = getUTCOffsetMinutes(tz);
  const t = ((m / 60) + 12) / 26;          // normalise −12..+14 → 0..1
  return Math.round(20 + t * 300);          // hue 20 (amber) … 320 (violet)
}

function tzColorPale(tz) {
  return `hsl(${tzOffsetHue(tz)},22%,88%)`;
}

function tzColorHover(tz) {
  return `hsl(${tzOffsetHue(tz)},62%,50%)`;
}

// ── UTC offset label ──────────────────────────────────────────────────────────

function fmtOffset(tz) {
  const m = getUTCOffsetMinutes(tz);
  const s = m >= 0 ? '+' : '-';
  const a = Math.abs(m);
  return `UTC${s}${Math.floor(a / 60)}${a % 60 ? ':' + String(a % 60).padStart(2, '0') : ''}`;
}

// ── SVG skeleton ──────────────────────────────────────────────────────────────

function createMapSVG() {
  const graticule  = d3.geoGraticule().step([15, 15])();
  const sphere     = { type: 'Sphere' };
  const gratPath   = getPath()(graticule) || '';
  const spherePath = getPath()(sphere)    || '';

  return `
<svg id="world-map-svg"
  viewBox="0 0 ${MAP_W} ${MAP_H}"
  xmlns="http://www.w3.org/2000/svg"
  role="img"
  aria-label="World map for timezone selection"
  style="width:100%;height:auto;display:block;border-radius:6px;cursor:default;">
  <path class="map-sphere"         d="${spherePath}"/>
  <path class="map-graticule"      d="${gratPath}"/>
  <g    id="tz-polygons"           aria-hidden="true"></g>
  <path class="map-sphere-outline" d="${spherePath}"/>
</svg>`;
}

// ── Load and render timezone polygons ─────────────────────────────────────────
// Fetches timezone-map.json (216 KB TopoJSON), renders a <path> per feature,
// then reapplies any selection highlights already in mapState.

async function loadAndRenderTimezones() {
  let topo;
  try {
    const res = await fetch('timezone-map.json');
    topo = await res.json();
  } catch (e) {
    console.warn('TimeZoneCheck: could not load timezone-map.json:', e);
    return;
  }

  // Mapshaper names the object after the source file — grab first key safely
  const objKey       = Object.keys(topo.objects)[0];
  const { features } = topojson.feature(topo, topo.objects[objKey]);
  const p            = getPath();

  buildPolygonIndex(features);

  const parts = features.map(f => {
    const tzid = f.properties && f.properties.tzid;
    if (!tzid) return '';
    const d = p(f);
    if (!d) return '';
    return `<path class="tz-polygon" data-tz="${tzid}" d="${d}" style="fill:${tzColorPale(tzid)}"/>`;
  });

  const el = document.getElementById('tz-polygons');
  if (el) {
    el.innerHTML = parts.join('');
    applyHighlights();   // paint home/away TZ if already set
  }
}

// ── Selection highlights ──────────────────────────────────────────────────────
// Walks every .tz-polygon and paints home (blue) / away (red) / pale (neutral).
// Safe to call before polygons exist — querySelectorAll returns empty list.

function applyHighlights() {
  const { homeTZ, awayTZ } = window.mapState || {};
  document.querySelectorAll('.tz-polygon').forEach(el => {
    const tz = el.dataset.tz;
    if (tz === polygonFor(homeTZ)) {
      el.style.fill = 'rgba(32,96,224,0.72)';
    } else if (tz === polygonFor(awayTZ)) {
      el.style.fill = 'rgba(224,48,48,0.72)';
    } else if (el !== _hoveredPoly) {
      el.style.fill = tzColorPale(tz);
    }
  });
}

// Public alias kept for compatibility with any external callers.
function refreshPins() { applyHighlights(); }

// ── Tooltip ───────────────────────────────────────────────────────────────────

function showTooltip(evt, tz) {
  const tt = document.getElementById('map-tooltip');
  if (!tt) return;

  const cRect = document.getElementById('map-container').getBoundingClientRect();
  tt.innerHTML =
    `<strong>${tz.replace(/_/g, '\u200b').replace(/\//g, ' / ')}</strong>` +
    `<span>${fmtOffset(tz)}</span>`;
  tt.classList.add('visible');

  // Prefer above-right of cursor; flip if near edges
  const tw = tt.offsetWidth  || 170;
  const th = tt.offsetHeight || 46;
  const mg = 14;

  let left = evt.clientX - cRect.left + mg;
  let top  = evt.clientY - cRect.top  - th - mg;

  if (left + tw > cRect.width  - 8) left = evt.clientX - cRect.left - tw - mg;
  if (top < 6)                        top  = evt.clientY - cRect.top  + mg;

  tt.style.left = `${left}px`;
  tt.style.top  = `${top}px`;
}

function hideTooltip() {
  const tt = document.getElementById('map-tooltip');
  if (tt) tt.classList.remove('visible');
}

// ── State helpers ─────────────────────────────────────────────────────────────

window.mapState = { phase: 'home', homeTZ: null, awayTZ: null };

// The map's tzids come from timezone-boundary-builder (current IANA names, e.g.
// "Asia/Kolkata") while the dropdown lists Intl.supportedValuesOf, which some
// browsers report under legacy aliases ("Asia/Calcutta"). Resolving both through
// Intl gives one canonical id per zone so the two sides can be compared.
const _canonCache = new Map();

function canonicalTZ(tz) {
  if (!tz) return null;
  if (!_canonCache.has(tz)) {
    let c = tz;
    try { c = new Intl.DateTimeFormat('en-US', { timeZone: tz }).resolvedOptions().timeZone; }
    catch (e) { /* unknown to this browser — fall back to the raw id */ }
    _canonCache.set(tz, c);
  }
  return _canonCache.get(tz);
}

function sameTZ(a, b) {
  return !!a && !!b && canonicalTZ(a) === canonicalTZ(b);
}

// ── Dropdown zone → map polygon ───────────────────────────────────────────────
// timezone-map.json merges every zone that keeps the same clock rules into one
// polygon (64 polygons vs ~420 dropdown zones): Buenos Aires lives inside the
// "America/Sao_Paulo" shape, Detroit inside "America/New_York", and so on.
// A zone is matched to its polygon by a rules signature: its UTC offset sampled
// weekly across the current year. The polygon whose signature differs in the
// fewest weeks wins, so a zone whose rules changed after the map data was built
// (e.g. Vancouver dropping the November fall-back) still lands on its nearest
// neighbour. Ties (New York vs Havana, whose switches differ only by hours) go
// to the larger polygon, which is the one that absorbed the merged zones.

const _sigCache = new Map();

// Returns an array of 53 weekly offset labels, or null for an unknown zone.
function tzSignature(tz) {
  if (!_sigCache.has(tz)) {
    let sig = null;
    try {
      const fmt   = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'longOffset' });
      const start = Date.UTC(new Date().getUTCFullYear(), 0, 1, 12);
      const out   = [];
      for (let w = 0; w < 53; w++) {
        const part = fmt.formatToParts(start + w * 7 * 864e5).find(p => p.type === 'timeZoneName');
        out.push(part ? part.value : '');
      }
      sig = out;
    } catch (e) { /* unknown zone — no signature */ }
    _sigCache.set(tz, sig);
  }
  return _sigCache.get(tz);
}

let _polyIndex   = null;        // [{ tz, sig }] sorted by area, largest first
const _polyCache = new Map();   // dropdown tz → polygon tz (or null)

function buildPolygonIndex(features) {
  _polyIndex = features
    .filter(f => f.properties && f.properties.tzid)
    .map(f => ({ tz: f.properties.tzid, sig: tzSignature(f.properties.tzid), area: d3.geoArea(f) }))
    .sort((a, b) => b.area - a.area);
  _polyCache.clear();
}

// Returns the data-tz of the polygon that shows `tz`, or null if none does
// (or the polygons have not loaded yet).
function polygonFor(tz) {
  if (!tz || !_polyIndex) return null;
  if (!_polyCache.has(tz)) {
    let best = _polyIndex.find(p => sameTZ(p.tz, tz)) || null;
    const sig = tzSignature(tz);
    if (!best && sig) {
      let bestDist = Infinity;
      for (const p of _polyIndex) {           // largest first → wins ties
        if (!p.sig) continue;
        const dist = sig.reduce((n, v, i) => n + (v !== p.sig[i]), 0);
        if (dist < bestDist) { best = p; bestDist = dist; }
        if (dist === 0) break;
      }
    }
    _polyCache.set(tz, best ? best.tz : null);
  }
  return _polyCache.get(tz);
}

// Selects tz in the dropdown, matching aliases; adds an option if none exists.
function syncDropdown(id, tz) {
  const sel = document.getElementById(id);
  if (!sel || !tz) return;
  const match = [...sel.options].find(o => o.value && sameTZ(o.value, tz));
  if (match) {
    match.selected = true;
  } else {
    const opt = new Option(tz.replace(/_/g, ' '), tz, true, true);
    sel.appendChild(opt);
  }
  refreshTZCombo(id);
}

// A disabled "Pick on the map…" first option, so a dropdown can show "nothing
// chosen yet" while the map is waiting for a click.
function showDropdownPlaceholder(id) {
  const sel = document.getElementById(id);
  if (!sel) return;
  let ph = sel.querySelector('option[data-placeholder]');
  if (!ph) {
    ph = new Option('Click the map or type to search\u2026', '');
    ph.dataset.placeholder = '';
    ph.disabled = true;
    sel.prepend(ph);
  }
  ph.selected = true;
  refreshTZCombo(id);
}

function removeDropdownPlaceholders() {
  const local = Intl.DateTimeFormat().resolvedOptions().timeZone;
  ['tz1', 'tz2'].forEach(id => {
    const sel = document.getElementById(id);
    const ph  = sel && sel.querySelector('option[data-placeholder]');
    if (!ph) return;
    const wasEmpty = sel.value === '';
    ph.remove();
    if (wasEmpty) syncDropdown(id, local);   // form mode needs a real value
    else          refreshTZCombo(id);
  });
}

// Dropdown → map. Ignored outside map mode so form mode behaves as before.
function onDropdownChange(evt) {
  if (document.getElementById('map-container').classList.contains('hidden')) return;
  const tz = evt.target.value;
  if (!tz) return;

  if (evt.target.id === 'tz1') {
    window.mapState.homeTZ = tz;
    if (window.mapState.phase === 'home') window.mapState.phase = 'away';
  } else {
    window.mapState.awayTZ = tz;
  }
  applyHighlights();

  const { homeTZ, awayTZ } = window.mapState;
  if (homeTZ && awayTZ) calculate();
}

document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('tz1').addEventListener('change', onDropdownChange);
  document.getElementById('tz2').addEventListener('change', onDropdownChange);
});

// ── Hover / click handlers ────────────────────────────────────────────────────

let _hoveredPoly = null;

// Restores a polygon to its correct colour (selected or pale).
function _restorePolyColor(el) {
  const tz = el.dataset.tz;
  const { homeTZ, awayTZ } = window.mapState || {};
  if      (tz === polygonFor(homeTZ)) el.style.fill = 'rgba(32,96,224,0.72)';
  else if (tz === polygonFor(awayTZ)) el.style.fill = 'rgba(224,48,48,0.72)';
  else                    el.style.fill = tzColorPale(tz);
}

function onMapClick(evt) {
  const target = evt.target.closest('.tz-polygon');
  if (!target) return;
  const tz = target.dataset.tz;
  if (!tz) return;

  if (window.mapState.phase === 'home') {
    window.mapState.homeTZ = tz;
    window.mapState.phase  = 'away';
    syncDropdown('tz1', tz);
    applyHighlights();
  } else {
    window.mapState.awayTZ = tz;
    syncDropdown('tz2', tz);
    applyHighlights();
    calculate();
  }
}

function onMapHover(evt) {
  const newTarget = evt.target.closest('.tz-polygon');

  if (newTarget !== _hoveredPoly) {
    if (_hoveredPoly) _restorePolyColor(_hoveredPoly);
    _hoveredPoly = newTarget;

    if (newTarget) {
      const tz = newTarget.dataset.tz;
      const { homeTZ, awayTZ } = window.mapState || {};
      if (tz !== polygonFor(homeTZ) && tz !== polygonFor(awayTZ)) {
        newTarget.style.fill = tzColorHover(tz);
      }
    }
  }

  if (_hoveredPoly) showTooltip(evt, _hoveredPoly.dataset.tz);
  else              hideTooltip();
}

function onMapLeave() {
  if (_hoveredPoly) { _restorePolyColor(_hoveredPoly); _hoveredPoly = null; }
  hideTooltip();
}

// ── initMapMode ───────────────────────────────────────────────────────────────

function initMapMode() {   // eslint-disable-line no-unused-vars
  const container = document.getElementById('map-container');
  if (!container) return;

  const browserTZ = Intl.DateTimeFormat().resolvedOptions().timeZone;
  window.mapState = { phase: 'away', homeTZ: browserTZ, awayTZ: null };

  container.innerHTML = `
    <div class="map-prompt-row">
      <button id="map-change-home" class="map-change-home-btn" type="button">Change Home</button>
    </div>
    ${createMapSVG()}
    <div id="map-tooltip" class="map-tooltip" role="tooltip"></div>
  `;

  syncDropdown('tz1', browserTZ);
  showDropdownPlaceholder('tz2');

  document.getElementById('map-change-home').addEventListener('click', () => {
    if (_hoveredPoly) { _restorePolyColor(_hoveredPoly); _hoveredPoly = null; }
    hideTooltip();
    window.mapState = { phase: 'home', homeTZ: null, awayTZ: null };
    showDropdownPlaceholder('tz1');
    showDropdownPlaceholder('tz2');
    applyHighlights();
    document.getElementById('results').classList.add('hidden');
  });

  // Async — does not block SVG interactivity
  loadAndRenderTimezones();

  const svg = document.getElementById('world-map-svg');
  svg.addEventListener('click',      onMapClick);
  svg.addEventListener('mousemove',  onMapHover);
  svg.addEventListener('mouseleave', onMapLeave);
}

// Called by setMode('form') in app.js.
function exitMapMode() {   // eslint-disable-line no-unused-vars
  removeDropdownPlaceholders();
}
