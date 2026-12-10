/* story.js - everything that moves: the camera, the story steps, and the time-lapse.
   sankey_render.js draws the still picture and hands over what this file needs as window.HC_CHART.
   Three parts: S1 camera, S2 story steps (camera + dimming + caption), S3 time-lapse (the reveal and the lineage counter). */
(function () {
  'use strict';

  const C = window.HC_CHART;
  const M = C.M, X = C.X, svg = C.svg, stage = C.stage, params = C.params;
  const clamp = HCModel.clamp;
  const reduceMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  if (params.get('embed') === '1') document.body.classList.add('embedded');

  // ---------- S1: the camera. The SVG viewBox is a window onto the drawing that can move and zoom ----------
  const cam = { x: 0, y: 0, w: C.SVG_W, h: C.H };
  const AXIS_TOP = C.AXIS_TOP;                   // where the header (the epoch tabs) sits when the camera is at the top of the drawing
  const HEADER = C.PANEL_TOP - C.AXIS_TOP + 8;   // the header covers this much of the top of the window (in drawing units), so frames leave room for it
  const PAD = 36;                                // breathing room around a framed rectangle

  function aspect() {   // a hidden stage has no size yet: fall back to a wide guess
    const a = stage.clientWidth / stage.clientHeight;
    return isFinite(a) && a > 0 ? a : 1.8;
  }
  function wholeFrame() {   // the whole drawing, centered
    let w = C.SVG_W, h = C.H;
    if (w / h < aspect()) w = h * aspect(); else h = w / aspect();
    return { x: (C.SVG_W - w) / 2, y: (C.H - h) / 2, w: w, h: h };
  }
  function snapInside(c) {   // a frame may not show more empty space than PAD beyond the drawing; one wider/taller than it is centered
    const x = c.w >= C.SVG_W + 2 * PAD ? (C.SVG_W - c.w) / 2 : clamp(c.x, -PAD, C.SVG_W + PAD - c.w);
    const y = c.h >= C.H + 2 * PAD ? (C.H - c.h) / 2 : clamp(c.y, -PAD, C.H + PAD - c.h);
    return { x: x, y: y, w: c.w, h: c.h };
  }
  function fitRect(x0, y0, x1, y1) {   // the smallest window that shows this rectangle in full, below the header
    const a = aspect();
    const w = Math.max((x1 - x0) + 2 * PAD, ((y1 - y0) + 2 * PAD + HEADER) * a);
    const h = w / a;
    return snapInside({ x: (x0 + x1) / 2 - w / 2, y: (y0 + y1) / 2 - (h + HEADER) / 2, w: w, h: h });
  }
  function setCam(c) {
    cam.x = c.x; cam.y = c.y; cam.w = c.w; cam.h = c.h;
    svg.setAttribute('viewBox', [cam.x, cam.y, cam.w, cam.h].join(' '));
    const scale = (stage.clientWidth / cam.w) || 0.5;   // screen pixels per drawing unit
    svg.classList.toggle('far', scale < 0.43);          // below this the names would be under 9 px: show the big labels instead
    // Text sizes are in drawing units, so rescale them with the zoom: names, ticks and captions stay about 11 to 13 px
    // on screen, as far as the row spacing (26 units) and the height of the tabs allow.
    svg.style.setProperty('--sp', clamp(11.5 / scale, 22, 25).toFixed(1) + 'px');
    svg.style.setProperty('--tick', clamp(12.5 / scale, 17, 24).toFixed(1) + 'px');
    svg.style.setProperty('--cap', clamp(13.5 / scale, 17, 22).toFixed(1) + 'px');
    C.gAxis.setAttribute('transform', 'translate(0,' + Math.max(0, cam.y - AXIS_TOP) + ')');   // the axis header rides along
    C.placeBreakLabel(cam.y + cam.h / 2);                                                       // and so does the SCALE CHANGE label
  }
  let flight = 0;
  function flyTo(target, ms) {
    cancelAnimationFrame(flight);
    if (reduceMotion || !ms) { setCam(target); return; }
    const a = { cx: cam.x + cam.w / 2, cy: cam.y + cam.h / 2, w: cam.w };
    const b = { cx: target.x + target.w / 2, cy: target.y + target.h / 2, w: target.w };
    const t0 = performance.now();
    (function move(now) {
      const t = clamp((now - t0) / ms, 0, 1);
      const k = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;        // ease in and out
      const w = Math.exp(Math.log(a.w) + (Math.log(b.w) - Math.log(a.w)) * k);   // zoom in log space so equal steps look equal
      const h = w / aspect();
      setCam({ x: a.cx + (b.cx - a.cx) * k - w / 2, y: a.cy + (b.cy - a.cy) * k - h / 2, w: w, h: h });
      if (t < 1) flight = requestAnimationFrame(move);
    })(t0);
  }
  function keepNear(c) {   // the window's center may not leave the drawing
    const cx = clamp(c.x + c.w / 2, 0, C.SVG_W), cy = clamp(c.y + c.h / 2, 0, C.H);
    return { x: cx - c.w / 2, y: cy - c.h / 2, w: c.w, h: c.h };
  }
  function zoomed(f, px, py) {   // f > 1 zooms in; (px, py) is the point that stays put, as fractions of the stage
    const w = clamp(cam.w / f, 420, C.SVG_W * 1.5), h = w / aspect();
    return keepNear({ x: cam.x + (cam.w - w) * px, y: cam.y + (cam.h - h) * py, w: w, h: h });
  }

  // ---------- S2: the story: each step is a camera frame, a set of ribbons to keep bright, and a caption ----------
  const alive = M.leaves.filter(function (l) { return l.extant; });
  const dated = M.leaves.filter(function (l) { return !l.extant && !l.undated; });
  const late = dated.filter(function (l) { return l.endYear >= 1890; });
  const undated = M.leaves.filter(function (l) { return l.undated; });
  const prehistoric = M.leaves.filter(function (l) { return l.era === 'prehistoric'; });
  const lostClade = M.treeNodes.cl_lost ? C.leavesUnder(M.treeNodes.cl_lost) : [];
  const splitT = M.treeNodes.primary_clade ? M.treeNodes.primary_clade.t : 3.4;
  const lostYs = lostClade.map(function (l) { return l.y; });

  function keysFor(leaves) {   // these leaves, plus every ribbon that leads to them
    const keys = {};
    leaves.forEach(function (l) { C.ancestryKeys(l).forEach(function (k) { keys[k] = true; }); });
    return keys;
  }
  const NAMES_X = C.LABEL_X + 430;   // far enough right to include the species names

  // cam() runs when the step is chosen, so it always uses the stage's current shape
  const STEPS = [
    { label: 'The whole story', cam: wholeFrame,
      text: 'Seven million years of evolution and extinction on one page: each ribbon is a lineage or species, its width represents the population (assumed for many), and a ribbon thins to a point when the lineage goes extinct.' },
    { label: 'A common ancestor', cam: function () { return fitRect(0, M.trunk.y - 330, X.xDeep(splitT) + 160, M.trunk.y + 330); },
      text: 'Millions of years ago, one finch-like ancestor reaches Hawaiʻi and begins to diversify in the unique island environment. Its descendants adapt into further niches, splitting again and again.' },
    { label: 'The radiation', cam: function () { return fitRect(X.xDeep(splitT) - 120, M.yTop - 40, X.deepEnd + 80, M.yBottom + 40); },
      text: 'About ' + splitT + ' million years ago (Campana et al., 2026), the family explodes into many branches. Certain lineages begin to specialize—some develop sickle-shaped bills for feeding on nectar.' },
    { label: 'The lost clade', focus: keysFor(lostClade),
      cam: function () { return fitRect(M.treeNodes.cl_lost.x - 80, Math.min.apply(null, lostYs) - 60, NAMES_X, Math.max.apply(null, lostYs) + 60); },
      text: lostClade.length + ' lineages share a common ancestor, none of which survive today.' },
    { label: 'Polynesians arrive', focus: keysFor(prehistoric), cam: wholeFrame,
      text: 'Voyaging Polynesians arrive around 1000 CE. ' + undated.length + ' species are known only from fossil records and have no extinction date. Their ribbons end at placeholder years spread between 1090 and 1760. Treat these as placeholder guesses, not estimates or measurements.' },
    { label: 'The mosquito era', focus: keysFor(late), cam: wholeFrame,
      text: late.length + ' of ' + dated.length + ' dated losses occur after 1890, in the years when avian malaria is thought to have reached the lowlands. The disease may have been carried by migratory birds before, but until humans introduced mosquitoes, there was no vector that could transmit the disease 	(Beadell et al., 2006).' },
    { label: 'Who is left', focus: keysFor(alive), cam: wholeFrame,
      text: alive.length + ' lineages remain. 14 are considered threatened by the IUCN (classified as Critically Endangered, Endangered, or Vulnerable). One, the ʻakikiki, is probably already extinct in the wild.' }
  ];

  // dimming: a step keeps its focus ribbons bright; hovering a ribbon (highlight() in the renderer) temporarily overrides it
  let focusKeys = null;
  function applyFocus() {
    svg.classList.toggle('focus', !!focusKeys);
    Object.keys(C.partsOf).forEach(function (key) {
      C.partsOf[key].forEach(function (element) { element.classList.toggle('dim', !!focusKeys && !focusKeys[key]); });
    });
  }
  C.onClear(applyFocus);

  document.getElementById('title').textContent = 'Hawaiian honeycreepers: a tale of rapid extinction.';
  const storyNav = document.getElementById('story');
  const caption = document.getElementById('caption');
  let current = 0;
  const stepButtons = STEPS.map(function (s, i) {
    const b = document.createElement('button');
    b.className = 'step';
    b.type = 'button';
    b.innerHTML = '<span class="n">' + (i === 0 ? '◎' : i) + '</span>' + s.label;
    b.addEventListener('click', function () { goStep(i, 1300); });
    storyNav.appendChild(b);
    return b;
  });
  function goStep(i, ms) {
    finishTimelapse();   // a chapter always shows the finished picture
    current = i;
    stepButtons.forEach(function (b, j) { b.setAttribute('aria-pressed', String(j === i)); });
    caption.textContent = STEPS[i].text;
    focusKeys = STEPS[i].focus || null;
    applyFocus();
    flyTo(STEPS[i].cam(), ms);
  }
  document.addEventListener('keydown', function (e) {
    const inField = e.target.closest && e.target.closest('input, select, textarea');
    const onButton = e.target.closest && e.target.closest('button, summary, a');   // Space already presses a focused button
    if (inField) return;
    if (e.key === 'Escape' && params.get('embed') === '1' && window.parent !== window) window.parent.postMessage({ type: 'hc-close' }, '*');   // the map page closes its drawer
    if (e.key === 'ArrowRight') goStep(Math.min(STEPS.length - 1, current + 1), 1300);
    if (e.key === 'ArrowLeft') goStep(Math.max(0, current - 1), 1300);
    if (e.key === ' ' && !onButton) { e.preventDefault(); toggle(); }
  });
  window.addEventListener('resize', function () { flyTo(STEPS[current].cam(), 0); });

  // drag to pan; Ctrl + wheel (or the buttons) to zoom; a plain wheel is left alone so the page can scroll
  let drag = null;
  svg.addEventListener('pointerdown', function (e) {
    if (e.button !== 0) return;
    drag = { x: e.clientX, y: e.clientY, cx: cam.x, cy: cam.y };
    cancelAnimationFrame(flight);
  });
  window.addEventListener('pointermove', function (e) {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) < 4) return;
    svg.classList.add('dragging');
    stepButtons.forEach(function (b) { b.setAttribute('aria-pressed', 'false'); });
    const k = cam.w / stage.clientWidth;
    setCam(keepNear({ x: drag.cx - dx * k, y: drag.cy - dy * k, w: cam.w, h: cam.h }));
  });
  window.addEventListener('pointerup', function () { drag = null; svg.classList.remove('dragging'); });
  svg.addEventListener('wheel', function (e) {
    if (!(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    const r = svg.getBoundingClientRect();
    setCam(zoomed(Math.exp(-e.deltaY * 0.0015), (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height));
  }, { passive: false });
  document.getElementById('zin').addEventListener('click', function () { flyTo(zoomed(1.5, 0.5, 0.5), 250); });
  document.getElementById('zout').addEventListener('click', function () { flyTo(zoomed(1 / 1.5, 0.5, 0.5), 250); });
  document.getElementById('zfit').addEventListener('click', function () { flyTo(STEPS[current].cam(), 600); });

  // ---------- S3: the time-lapse. A clip rectangle uncovers the drawing from left to right ----------
  // p runs 0 -> 1. The deep-time panel gets the first P_BREAK of it, the human epoch most of the rest, and the last
  // sliver sweeps across the species names. x is linear in p inside each panel, so the pace matches what you see.
  const P_BREAK = 0.40, P_NOW = 0.96;
  const DURATION = 17000;   // ms for a full run
  function frontOf(p) {     // the x the reveal has reached
    if (p <= P_BREAK) return X.xDeep(M.stem) - 10 + (X.deepEnd + 12 - (X.xDeep(M.stem) - 10)) * (p / P_BREAK);
    if (p <= P_NOW) return X.humanOrigin + (X.X_NOW - X.humanOrigin) * ((p - P_BREAK) / (P_NOW - P_BREAK));
    return X.X_NOW + (C.SVG_W - X.X_NOW) * ((p - P_NOW) / (1 - P_NOW));
  }
  function myaOf(x) {       // inverse of X.xDeep (it falls as mya rises), by bisection
    let lo = 0.5, hi = M.stem;
    for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2; if (X.xDeep(mid) > x) lo = mid; else hi = mid; }
    return (lo + hi) / 2;
  }
  function countAt(x) {     // lineages alive at x: the ribbons that cross it (the founder counts as one)
    if (x < M.trunk.x1) return 1;
    let n = 0;
    M.ribbons.forEach(function (r) {
      const stillThere = r.isLeaf && r.node.extant ? x <= r.x1 : x < r.x1;   // survivors run to the "now" line, inclusive
      if (x >= r.x0 && stillThere) n++;
    });
    return n;
  }

  // the clip, applied to everything that draws the lineages (the panel, bands and axes are not clipped)
  const clipRect = C.el('rect', { x: -4000, y: -4000, width: C.SVG_W + 8000, height: C.H + 8000 }, C.el('clipPath', { id: 'reveal' }, C.defs));
  [C.groups.rib, C.groups.nodes, C.groups.glyph, C.groups.lab, C.groups.guide].forEach(function (g) { g.setAttribute('clip-path', 'url(#reveal)'); });
  const playhead = C.el('line', { x1: 0, x2: 0, y1: C.PANEL_TOP, y2: M.yBottom + 48, 'class': 'playhead', display: 'none' }, C.groups.over);
  const phMark = C.el('path', { d: 'M-7,-9 L7,-9 L0,2 Z', 'class': 'ph-mark', display: 'none' }, C.gAxis);

  // lineages-through-time: the count at each moment, drawn small in the sidebar. It is also the scrubber.
  const ltt = document.getElementById('ltt');
  const LX0 = 8, LX1 = 292, LY0 = 10, LY1 = 66;
  const series = [];
  for (let i = 0; i <= 300; i++) series.push(countAt(Math.min(frontOf(i / 300), X.X_NOW)));
  const maxN = Math.max.apply(null, series);
  function lx(p) { return LX0 + (LX1 - LX0) * p; }
  function ly(n) { return LY1 - (LY1 - LY0) * n / maxN; }
  const area = series.map(function (n, i) { return lx(i / 300).toFixed(1) + ',' + ly(n).toFixed(1); }).join('L');
  C.el('path', { d: 'M' + LX0 + ',' + LY1 + 'L' + area + 'L' + LX1 + ',' + LY1 + 'Z', 'class': 'area' }, ltt);
  C.el('line', { x1: lx(P_BREAK), x2: lx(P_BREAK), y1: LY0 - 4, y2: LY1, 'class': 'brk' }, ltt);
  [[0, '7.2 mya', 'start'], [P_BREAK, '1000 CE', 'middle'], [P_NOW, 'now', 'middle']].forEach(function (a) {
    C.txt(lx(a[0]), 82, a[1], 'axis-t', a[2], ltt);
  });
  C.txt(LX0, LY0 + 4, String(maxN), 'axis-t', 'start', ltt);
  const lttLine = C.el('line', { x1: 0, x2: 0, y1: LY0 - 4, y2: LY1, 'class': 'ph' }, ltt);
  const lttDot = C.el('circle', { r: 3.6, cx: 0, cy: 0, 'class': 'dot' }, ltt);

  const whenEl = document.getElementById('when'), countEl = document.getElementById('count'), noteEl = document.getElementById('msnote');
  const playBtn = document.getElementById('play');
  let P = 1, playing = false, raf = 0, last = 0, hasPlayed = false;

  function show(element, on) { if (on) element.removeAttribute('display'); else element.setAttribute('display', 'none'); }

  function setP(value) {
    P = clamp(value, 0, 1);
    const done = P >= 1;
    const x = done ? C.SVG_W : frontOf(P);
    clipRect.setAttribute('width', done ? C.SVG_W + 8000 : 4000 + x);
    svg.classList.toggle('tl', !done);   // while the time-lapse is partway, a milestone appears only once the reveal has passed it
    show(playhead, !done);
    show(phMark, !done);
    playhead.setAttribute('x1', x); playhead.setAttribute('x2', x);
    phMark.setAttribute('transform', 'translate(' + x + ',' + (C.AXIS_Y + 15) + ')');
    const n = countAt(Math.min(x, X.X_NOW));
    countEl.textContent = n;
    if (done) whenEl.textContent = 'Today';
    else if (x <= X.deepEnd + 12) whenEl.textContent = '≈ ' + myaOf(x).toFixed(1) + ' million years ago';
    else whenEl.textContent = Math.round(Math.min(X.yearOfX(x), M.cfg.currentYear)) + ' CE';
    let note = '';
    C.msGroups.forEach(function (g) {
      const passed = +g.getAttribute('data-x') <= x;
      g.classList.toggle('on', passed);
      if (passed && !done) note = g.getAttribute('data-label');
    });
    noteEl.textContent = note;
    const px = lx(Math.min(P, 1));
    lttLine.setAttribute('x1', px); lttLine.setAttribute('x2', px);
    lttDot.setAttribute('cx', px); lttDot.setAttribute('cy', ly(n));
    ltt.setAttribute('aria-valuenow', Math.round(P * 100));
  }
  function tick(now) {
    setP(P + clamp(now - last, 0, 100) / DURATION);
    last = now;
    if (P >= 1) { stop(); return; }
    raf = requestAnimationFrame(tick);
  }
  function play() {
    if (P >= 1) setP(0);
    hasPlayed = playing = true;
    playBtn.textContent = '❚❚ Pause';
    last = performance.now();
    raf = requestAnimationFrame(tick);
  }
  function stop() {
    playing = false;
    cancelAnimationFrame(raf);
    playBtn.textContent = P >= 1 ? '▶ Play' : '▶ Resume';
  }
  function toggle() { if (playing) stop(); else play(); }
  function finishTimelapse() { if (P < 1 || playing) { stop(); setP(1); } }
  function replay() { goStep(0, 700); setP(0); play(); }   // back to the overview, then run from the founder
  playBtn.addEventListener('click', toggle);
  document.getElementById('replay').addEventListener('click', replay);

  // dragging on the sparkline scrubs through time
  function scrub(e) {
    const r = ltt.getBoundingClientRect();
    stop();
    setP(((e.clientX - r.left) / r.width * 300 - LX0) / (LX1 - LX0));   // the svg is 300 units wide; the plot spans LX0..LX1
  }
  let scrubbing = false;
  ltt.addEventListener('pointerdown', function (e) { scrubbing = true; ltt.setPointerCapture(e.pointerId); scrub(e); });
  ltt.addEventListener('pointermove', function (e) { if (scrubbing) scrub(e); });
  ltt.addEventListener('pointerup', function () { scrubbing = false; });
  ltt.addEventListener('keydown', function (e) {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault(); e.stopPropagation();   // the arrows scrub here; they must not also change the chapter
    stop();
    setP(P + (e.key === 'ArrowRight' ? 0.02 : -0.02));
  });

  // the drawer on the map page tells us when it opens: run the time-lapse once
  window.addEventListener('message', function (e) {
    const sameSite = location.protocol === 'file:' || e.origin === location.origin;   // file:// pages have no usable origin
    if (!sameSite || !e.data || e.data.type !== 'hc-open') return;
    if (!hasPlayed && !reduceMotion) replay();
  });

  // ---------- palette picker, and the first view ----------
  const paletteSelect = document.getElementById('palette');
  Object.keys(HC_PALETTES).forEach(function (k) {
    const o = document.createElement('option');
    o.value = k; o.textContent = HC_PALETTES[k].label; o.selected = HC_PALETTES[k] === C.PAL;
    paletteSelect.appendChild(o);
  });
  paletteSelect.addEventListener('change', function () {
    const q = new URLSearchParams(location.search);
    q.set('pal', paletteSelect.value);
    location.search = q.toString();
  });
  if (window.innerHeight < 1100) document.getElementById('legend-box').open = false;   // short windows: keep the sidebar compact

  const stepParam = params.get('step');
  goStep(stepParam !== null && +stepParam >= 0 && +stepParam < STEPS.length ? +stepParam : 0, 0);
  setP(1);
  if (params.get('t') !== null) setP(+params.get('t'));       // ?t=0.5 freezes the time-lapse halfway (for screenshots)
  else if (params.get('autoplay') === '1') setTimeout(replay, 400);
})();
