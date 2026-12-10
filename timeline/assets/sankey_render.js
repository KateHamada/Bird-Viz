(function () {
  'use strict';

  // The chart is drawn for the stage it will live in: a wider stage gets proportionally wider time panels, so the
  // picture fills the window instead of leaving empty margins. (A hidden stage has no size yet: keep the defaults.)
  const stage = document.getElementById('stage');
  const stageAspect = stage.clientWidth / stage.clientHeight;
  const kx = isFinite(stageAspect) && stageAspect > 0 ? HCModel.clamp(stageAspect / 1.33, 0.9, 1.5) : 1;
  const M = HCModel.build({   // layout and geometry come from the model; this file never recomputes them
    humanWidth: Math.round(HCModel.DEFAULTS.humanWidth * kx),
    deepKnots: HCModel.DEFAULTS.deepKnots.map(function (k) { return [k[0], Math.round(k[1] * kx)]; }),
    topPad: HCModel.DEFAULTS.topPad + 30   // room above the first row for the epoch tabs and the strip of event labels
  });
  const X = M.X;               // x scales: X.xDeep(mya), X.xCE(year), plus X.humanOrigin, X.humanEnd, X.X_NOW
  window.HC_MODEL = M;         // the console cannot see inside this wrapper, so expose the model for debugging

  // ---------- palette: every color this file draws comes from palettes.js (?pal=site | kate | poc | night) ----------
  const params = new URLSearchParams(location.search);
  const PAL = HC_PALETTES[params.get('pal')] || HC_PALETTES.site;
  Object.keys(PAL.css).forEach(function (k) { document.documentElement.style.setProperty('--' + k, PAL.css[k]); });
  Object.keys(PAL.era).forEach(function (k) { document.documentElement.style.setProperty('--' + k, PAL.era[k]); });

  // ---------- helpers ----------
  const NS = 'http://www.w3.org/2000/svg';

  // Make one SVG element, set its attributes, append it to parent.
  // It must be createElementNS: createElement('rect') makes an HTML element that <svg> silently ignores.
  function el(tag, attrs, parent) {
    const node = document.createElementNS(NS, tag);
    for (const name in attrs) {
      if (attrs[name] != null) node.setAttribute(name, attrs[name]);
    }
    if (parent) parent.appendChild(node);
    return node;
  }

  function txt(x, y, s, cls, anchor, parent) {
    const t = el('text', { x: x, y: y, 'class': cls || '', 'text-anchor': anchor || 'start' }, parent);
    t.textContent = s;
    return t;
  }

  function compactN(v) {   // 605000 -> "605k"
    if (v >= 1e6) return (v / 1e6).toFixed(1).replace(/\.0$/, '') + 'M';
    if (v >= 1e4) return Math.round(v / 1e3) + 'k';
    if (v >= 1e3) return (v / 1e3).toFixed(1).replace(/\.0$/, '') + 'k';
    return String(Math.round(v));
  }

  // ---------- canvas ----------
  const H = M.HCanvas;             // total height: last row plus bottom padding
  const LABEL_X = X.X_NOW + 84;    // names start close to the "now" line
  const SVG_W = LABEL_X + 440;     // room for the longest name at the largest size

  const svg = document.getElementById('chart');
  svg.setAttribute('viewBox', '0 0 ' + SVG_W + ' ' + H);   // our own coordinate system; CSS scales it to the window

  // SVG has no z-index: whatever is added later paints on top. So make the layers once, in paint order.
  const gBg = el('g', {}, svg);                                   // panel, bands, grid, milestones
  const gGuide = el('g', { 'pointer-events': 'none' }, svg);      // the dotted leaders from ribbon tips to names (revealed with the ribbons)
  const gRib = el('g', {}, svg);                                  // ribbons: the only layer that takes the mouse
  const gNodes = el('g', { 'pointer-events': 'none' }, svg);
  const gOver = el('g', { 'pointer-events': 'none' }, svg);       // axis break and axes, above the ribbons
  const gGlyph = el('g', { 'pointer-events': 'none' }, svg);
  const gLab = el('g', { 'pointer-events': 'none' }, svg);        // text last, so nothing covers it
  const gHead = el('g', { 'pointer-events': 'none' }, svg);       // the axis header rides above everything, labels included

  // ---------- rows: one per species, y straight from the model ----------
  const partsOf = {};   // species key -> every element drawn for it, so later stages can dim or hide them together
  const labelOf = {};   // species key -> its label group (later stages add marks to it)

  function register(key, element) {
    if (!partsOf[key]) partsOf[key] = [];
    partsOf[key].push(element);
  }

  M.leaves.forEach(function (leaf) {
    // a dotted leader from the tip of the ribbon (or from the "now" line, for a survivor) to the name; it eases onto
    // the name's row, so a ribbon that vanished early is still tied to its label
    const tipX = leaf.extant ? X.X_NOW : leaf.endX + 3;
    const tipY = leaf.extant ? leaf.y : M.ribbonAt(leaf.ribbon, leaf.endX).y;
    const gx = LABEL_X - 28, gmid = (tipX + gx) / 2;
    const guide = el('path', { d: 'M' + f1(tipX) + ',' + f1(tipY) + ' C' + f1(gmid) + ',' + f1(tipY) + ' ' + f1(gmid) + ',' + f1(leaf.y) +
      ' ' + f1(gx) + ',' + f1(leaf.y), 'class': 'row-guide' }, gGuide);

    const group = el('g', { 'class': 'row', 'data-key': leaf.key, 'data-era': leaf.era }, gLab);
    const name = el('text', { x: LABEL_X, y: leaf.y + 7, 'class': 'sp-label ' + (leaf.extant ? 'extant' : 'extinct') }, group);
    name.textContent = leaf.species.common_name;

    // year or population goes in a tspan of the SAME text element, so name and number can never overlap
    let meta = '';
    if (leaf.extant && leaf.pop) meta = '≈' + compactN(leaf.nowN);
    if (!leaf.extant) meta = leaf.undated ? '†' : '† ' + leaf.endYear;
    if (meta) {
      const sub = el('tspan', { 'class': 'sp-sub', dx: 9 }, name);
      sub.textContent = meta;
    }

    labelOf[leaf.key] = group;
    register(leaf.key, guide);
    register(leaf.key, group);
  });

  // ---------- R2: the frame ----------
  const Y_TOP = M.yTop - 26;         // first row, plus a margin
  const Y_BOT = M.yBottom + 26;      // last row, plus a margin
  // From the top: the epoch tabs (caption and axis), a strip for the event labels, then the first row.
  const MS_ROW = 27;                 // pitch of the event-label rows
  const PANEL_TOP = M.yTop - 106;    // the strip above the first ribbon holds up to three rows of event labels
  const PANEL_H = (Y_BOT + 30) - PANEL_TOP;
  const AXIS_Y = PANEL_TOP - 18;     // baseline of the tick labels (they sit inside the tabs)
  const TAB_TOP = PANEL_TOP - 84;    // where the tabs begin
  const PANEL_X0 = 14, PANEL_X1 = X.humanEnd + 10, PANEL_R = 10;
  const BREAK_L = X.deepEnd + 22;    // the two edges of the axis break (drawn further down)
  const BREAK_R = X.humanOrigin - 22;

  // square top corners (the tabs stand on them), rounded bottom corners
  el('path', { d: 'M' + PANEL_X0 + ',' + PANEL_TOP + 'H' + PANEL_X1 + 'V' + (PANEL_TOP + PANEL_H - PANEL_R) +
    'A' + PANEL_R + ',' + PANEL_R + ' 0 0 1 ' + (PANEL_X1 - PANEL_R) + ',' + (PANEL_TOP + PANEL_H) +
    'H' + (PANEL_X0 + PANEL_R) + 'A' + PANEL_R + ',' + PANEL_R + ' 0 0 1 ' + PANEL_X0 + ',' + (PANEL_TOP + PANEL_H - PANEL_R) + 'Z',
    'class': 'panel' }, gBg);

  // The model turns a year into an x position; we only draw what it says.
  function band(fromYear, toYear, color, opacity) {
    const x0 = X.xCE(fromYear);
    const x1 = X.xCE(toYear);
    el('rect', { x: x0, y: PANEL_TOP, width: x1 - x0, height: PANEL_H, fill: color, 'fill-opacity': opacity, 'class': 'band' }, gBg);
  }
  band(1000, 1778, PAL.band.polynesian[0], PAL.band.polynesian[1]);        // Polynesian era
  band(1826, 1900, PAL.band.culex[0], PAL.band.culex[1]);                  // Culex mosquito present
  band(1900, M.cfg.currentYear, PAL.band.malaria[0], PAL.band.malaria[1]);     // avian malaria era

  // A faint grid at the axis ticks. (The proof of concept drew a line at every fork time instead; without fork
  // bars those columns only added grid noise.)
  [X.xDeep(7.2), X.xDeep(6), X.xDeep(5), X.xDeep(4), X.xDeep(3), X.xDeep(2), X.xDeep(1), X.xDeep(0.5),
   X.xCE(1000), X.xCE(1500), X.xCE(1778), X.xCE(1826), X.xCE(1900), X.xCE(1950), X.xCE(2000)].forEach(function (x) {
    el('line', { x1: x, y1: PANEL_TOP + 8, x2: x, y2: PANEL_TOP + PANEL_H - 8, 'class': 'time-grid' }, gBg);
  });

  // ---------- two x axes: millions of years on the left, calendar years on the right ----------
  const gAxis = el('g', { 'class': 'axis' }, gHead);
  // The header rides at the top of the camera (see the camera code), so it gets its own background.
  el('rect', { x: 0, y: TAB_TOP - 8, width: SVG_W, height: PANEL_TOP - TAB_TOP + 8, 'class': 'axis-bg' }, gAxis);

  // One tab per epoch, standing on the panel. The caption and the axis live inside it, so the two time scales read
  // as two separate frames of reference and the break between them can stay quiet.
  const TAB_R = 12;
  function tab(x0, x1, kind) {
    const outline = 'M' + x0 + ',' + (PANEL_TOP + 1) + 'V' + (TAB_TOP + TAB_R) + 'Q' + x0 + ',' + TAB_TOP + ' ' + (x0 + TAB_R) + ',' + TAB_TOP +
      'H' + (x1 - TAB_R) + 'Q' + x1 + ',' + TAB_TOP + ' ' + x1 + ',' + (TAB_TOP + TAB_R) + 'V' + (PANEL_TOP + 1);
    el('path', { d: outline + 'Z', 'class': 'tab-fill ' + kind }, gAxis);
    el('path', { d: outline, 'class': 'tab-edge' }, gAxis);
  }
  tab(PANEL_X0, BREAK_L, 'deep');
  tab(BREAK_R, PANEL_X1, 'human');

  function tick(x, label, minor, anchor, pair) {
    el('line', { x1: x, y1: AXIS_Y + 5, x2: x, y2: AXIS_Y + 15, stroke: PAL.tick }, gAxis);
    // 'minor' labels are hidden when the camera is far away; a 'pair' label is re-centered there (see timeline.css)
    txt(x, AXIS_Y, label, [minor ? 'minor' : '', pair ? 'pair' : ''].join(' ').trim() || null, anchor || 'middle', gAxis);
  }
  function caption(x, strong, rest) {   // "DEEP TIME" in bold, "(millions of years ago)" lighter
    const t = txt(x, AXIS_Y - 40, strong, 'panel-cap', 'start', gAxis);
    el('tspan', { 'class': 'cap-sub' }, t).textContent = rest;
  }

  caption(PANEL_X0 + 18, 'DEEP TIME', ' (millions of years ago)');
  [7.2, 6, 5, 4, 3, 2, 1, 0.5].forEach(function (mya) {
    // the first label starts at its tick instead of being centered on it, so it is not cut off at the left edge of the view
    tick(X.xDeep(mya), mya === 7.2 ? '7.2 mya' : String(mya), [6, 5, 4, 2, 0.5].indexOf(mya) >= 0, mya === 7.2 ? 'start' : null);
  });

  caption(BREAK_R + 18, 'HUMAN EPOCH', ' (calendar years)');
  [1000, 1500, 1778, 1826, 1900, 1950, 2000].forEach(function (year) {
    // 1778 and 1826 are only about 50 units apart: the first label hangs to the left of its tick, the second to the right
    tick(X.xCE(year), String(year), [1500, 1778, 1950, 2000].indexOf(year) >= 0, year === 1778 ? 'end' : year === 1826 ? 'start' : null, year === 1778 || year === 1826);
  });
  tick(X.X_NOW, 'now');

  // ---------- the axis break ----------
  // One band whose two edges ARE the zigzags, so the band is cropped by them. (The proof of concept used a plain
  // rectangle, and the right zigzag stuck out of it.) The label is short and horizontal.
  const ZIG = 6;   // how far a zigzag steps sideways; it steps every 20 px

  function zigPoints(x) {   // top to bottom
    const bottom = PANEL_TOP + PANEL_H;
    const pts = [[x, PANEL_TOP]];
    for (let y = PANEL_TOP + 20, s = 1; ; y += 20, s++) {
      const yy = Math.min(y, bottom);
      pts.push([x + (s % 2) * ZIG, yy]);
      if (yy >= bottom) break;
    }
    return pts;
  }
  function pathOf(pts, first) {
    return pts.map(function (p, i) { return (i === 0 ? first : 'L') + p[0] + ',' + p[1]; }).join('');
  }
  const zigL = zigPoints(BREAK_L);
  const zigR = zigPoints(BREAK_R);
  el('path', { d: pathOf(zigL, 'M') + pathOf(zigR.slice().reverse(), 'L') + 'Z', 'class': 'break-band' }, gOver);
  el('path', { d: pathOf(zigL, 'M'), 'class': 'break-zig' }, gOver);
  el('path', { d: pathOf(zigR, 'M'), 'class': 'break-zig' }, gOver);
  const BREAK_X = (BREAK_L + BREAK_R) / 2 + ZIG / 2;
  // One vertical label that rides at the middle of the camera (see setCam in story.js), so it is in view whenever the break is.
  const breakLabel = txt(0, 0, 'TIMESCALE CHANGE', 'break-label', 'middle', gOver);
  breakLabel.setAttribute('dy', '0.35em');
  function placeBreakLabel(cy) {
    const y = HCModel.clamp(cy, PANEL_TOP + 100, PANEL_TOP + PANEL_H - 100);
    breakLabel.setAttribute('transform', 'translate(' + (BREAK_X + 4.5) + ',' + y + ') rotate(-90)');
  }
  placeBreakLabel((Y_TOP + Y_BOT) / 2);

  // ---------- milestone lines (human epoch), labeled in the strip at the top of the panel ----------
  // A label goes in the first row where it does not run into an earlier one. A long label near the right edge hangs
  // to the left of its line (to the right it would run into the names).
  const MS_Y0 = PANEL_TOP + 25, msRows = [];
  const msGroups = [];   // story.js fades these in as the time-lapse passes them
  function milestone(year, color, label, width, dash) {
    const x = X.xCE(year);
    const g = el('g', { 'class': 'ms', 'data-x': x, 'data-label': label }, gBg);
    const text = txt(x + 6, 0, label, 'milestone', 'start', g);
    text.setAttribute('fill', color);   // a color per line, so it cannot live in the shared CSS class
    const w = text.getComputedTextLength() || label.length * 10.5;   // 0 while the page is hidden: fall back to an estimate
    const anchor = x + 6 + w > X.humanEnd + 6 ? 'end' : 'start';
    const from = anchor === 'start' ? x + 6 : x - 6 - w, to = from + w;
    let row = 0;
    while (msRows[row] && msRows[row].some(function (r) { return from < r[1] + 10 && to > r[0] - 10; })) row++;
    (msRows[row] = msRows[row] || []).push([from, to]);
    const y = MS_Y0 + row * MS_ROW;
    text.setAttribute('x', anchor === 'start' ? x + 6 : x - 6);
    text.setAttribute('y', y);
    text.setAttribute('text-anchor', anchor);
    el('line', { x1: x, y1: y - 17, x2: x, y2: Y_BOT + 22, stroke: color, 'stroke-width': width || 1,
      'stroke-dasharray': dash || '3 4', 'stroke-opacity': 0.8, 'class': 'milestone-line' }, g);
    msGroups.push(g);
  }
  milestone(1000, PAL.milestone.polynesian, '≈1000 Polynesians arrive');
  milestone(1778, PAL.milestone.cook, '1778 Cook');
  milestone(1826, PAL.milestone.culex, '1826 Culex mosquito');
  milestone(1900, PAL.milestone.malaria, '1900 avian malaria spreads');
  milestone(2023, PAL.milestone.usfws, '2023 USFWS declares 6 honeycreepers extinct', 1.6, '5 3');
  el('line', { x1: X.X_NOW, y1: PANEL_TOP + 8, x2: X.X_NOW, y2: Y_BOT + 22, 'class': 'now-line' }, gBg);

  // ---------- R3: ribbons ----------
  const ERA_COLOR = PAL.era;
  const STEM = PAL.stem;   // shared ancestry: lilac in the proof of concept, cool slate in the "kate" palette

  function f1(v) {   // one decimal is plenty for pixels and keeps the path strings short
    return (Math.round(v * 10) / 10).toString();
  }

  // pts = [[x, y_center, width], ...]. A stroke cannot change width, so draw the OUTLINE instead:
  // along the top edge (y - w/2) left to right, back along the bottom edge (y + w/2) right to left, close.
  function ribbonPath(pts) {
    const top = [];
    const bottom = [];
    pts.forEach(function (p) {
      top.push(f1(p[0]) + ',' + f1(p[1] - p[2] / 2));
      bottom.push(f1(p[0]) + ',' + f1(p[1] + p[2] / 2));
    });
    bottom.reverse();
    return 'M' + top.join('L') + 'L' + bottom.join('L') + 'Z';
  }

  // the founding trunk is a ribbon of constant width, so two points are enough
  const trunk = M.trunk;
  // The founding lineage starts thin (one small founding population) and swells into the first fork, so it is not a block.
  const trunkPts = [];
  for (let i = 0; i <= 24; i++) {
    const t = i / 24;
    trunkPts.push([trunk.x0 + (trunk.x1 - trunk.x0) * t, trunk.y, trunk.H * (0.3 + 0.7 * HCModel.smooth(t))]);
  }
  el('path', { d: ribbonPath(trunkPts), fill: STEM.fill, 'fill-opacity': PAL.ribbonOpacity, 'class': 'stem' }, gRib);

  const ribbonOf = {};   // key -> the <g> of that ribbon

  // clade ribbons first (shared ancestry), species ribbons after, in the color of their fate
  M.ribbons.forEach(function (r) {
    if (r.isLeaf) return;
    const group = el('g', { 'class': 'ribbon clade', 'data-key': r.key }, gRib);
    el('path', { d: ribbonPath(r.pts), fill: STEM.fill, 'fill-opacity': PAL.ribbonOpacity }, group);   // no outline: a fork is one ribbon splitting
    ribbonOf[r.key] = group;
    register(r.key, group);
  });

  M.leaves.forEach(function (leaf) {
    const color = ERA_COLOR[leaf.era];
    const group = el('g', { 'class': 'ribbon species', 'data-key': leaf.key, 'data-era': leaf.era }, gRib);
    el('path', { d: ribbonPath(leaf.ribbon.pts), fill: color, 'fill-opacity': PAL.ribbonOpacity }, group);
    ribbonOf[leaf.key] = group;
    register(leaf.key, group);
  });

  // ---------- R4: marks on the ribbons ----------
  // (The proof of concept drew a dark bar at every fork. Without it a fork is just one ribbon splitting into its children.)

  txt(trunk.x0 + 6, trunk.y - trunk.H * 0.15 - 34, 'Honeycreeper founding lineage', 'trunk-label', 'start', gLab);
  txt(trunk.x0 + 6, trunk.y - trunk.H * 0.15 - 14, 'split from an Asian rosefinch ancestor (Carpodacus) ≈ ' + M.stem + ' mya', 'trunk-sub', 'start', gLab);

  // Only a few clades get a name; the keys are the model's internal node keys. Each name sits on its own ribbon (the stem
  // that leads into the clade, and its first fork) so there is no doubt which trunk it names. The two thin clades get a
  // short leader and a dot on their fork instead, because their ribbon is too thin to hold two lines of text.
  // dx, dy: the text block's top-left corner, measured from the clade's first fork (its x, and the centre of its ribbon).
  // from: where the leader leaves the text block, measured the same way.
  const CLADE_FONT = 26;
  const CLADE_LABELS = {
    primary_clade: { lines: ['primary clade', '(initial radiation)'], dx: -70, dy: -30 },
    cl_finch: { lines: ['the finch-billed clade', '(conical beaks)'], dx: -90, dy: -32 },
    cl_G: { lines: ['ʻamakihi + ʻakepa +', 'nukupuʻu & kin'], dx: -90, dy: -40 },
    cl_lost: { lines: ['the lost clade', '— not one survivor'], dx: -76, dy: -24 },
    cl_nectar: { lines: ['red-accented', 'nectar-feeders'], dx: -208, dy: -104, from: [-21, -44] },
    cl_akialoa_magumma: { lines: ['ʻakialoa + ʻanianiau'], dx: -277, dy: -15, from: [-24, 0] }
  };
  Object.keys(CLADE_LABELS).forEach(function (key) {
    const n = M.treeNodes[key], c = CLADE_LABELS[key];
    const left = n.x + c.dx, top = n.cyDraw + c.dy;
    const label = el('text', { x: left, y: top + CLADE_FONT * 0.85, 'class': 'clade-label', 'text-anchor': 'start' }, gLab);
    c.lines.forEach(function (line, i) {
      el('tspan', { x: left, dy: i ? CLADE_FONT * 1.15 : 0 }, label).textContent = line;
    });
    register(key, label);   // the name dims with its clade: in a focused step, and when another ribbon is hovered
    if (c.from) {
      register(key, el('line', { x1: n.x + c.from[0], y1: n.cyDraw + c.from[1], x2: n.x + 4, y2: n.cyDraw, 'class': 'clade-leader' }, gLab));
      register(key, el('circle', { cx: n.x + 4, cy: n.cyDraw, r: 5.5, 'class': 'clade-dot' }, gLab));
    }
  });

  const defs = el('defs', {}, svg);   // reusable things live here: gradients, patterns

  // diagonal white stripes; laid over a ribbon they say "placement inferred, no DNA"
  const hatch = el('pattern', { id: 'hatch', width: 6, height: 6, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }, defs);
  el('line', { x1: 0, y1: 0, x2: 0, y2: 6, stroke: '#ffffff', 'stroke-width': 2, 'stroke-opacity': 0.5 }, hatch);

  M.leaves.forEach(function (leaf) {
    const r = leaf.ribbon;
    const group = ribbonOf[leaf.key];

    // Gradient in chart coordinates (userSpaceOnUse): lilac at the fork, the fate color 120 px after the fork's S-curve.
    const id = 'grad_' + leaf.key;
    const grad = el('linearGradient', { id: id, gradientUnits: 'userSpaceOnUse', x1: r.x0, y1: 0, x2: r.x0 + r.hop + 120, y2: 0 }, defs);
    el('stop', { offset: '0', 'stop-color': STEM.fill }, grad);
    el('stop', { offset: '1', 'stop-color': ERA_COLOR[leaf.era] }, grad);
    group.querySelector('path').setAttribute('fill', 'url(#' + id + ')');   // replaces the flat era color from R3

    if (leaf.species.has_dna === 'no') {
      // The stripes fade in while the ribbon bends away from its fork, instead of starting with a hard edge there.
      // A mask is a stencil: where it is white the stripes show, where it is transparent they do not.
      const fade = el('linearGradient', { id: 'fade_' + leaf.key, gradientUnits: 'userSpaceOnUse', x1: r.x0, y1: 0, x2: r.x0 + r.hop * 0.6, y2: 0 }, defs);
      el('stop', { offset: '0', 'stop-color': '#fff', 'stop-opacity': 0 }, fade);
      el('stop', { offset: '1', 'stop-color': '#fff', 'stop-opacity': 1 }, fade);
      const stencil = el('mask', { id: 'stencil_' + leaf.key, maskUnits: 'userSpaceOnUse', x: 0, y: 0, width: SVG_W, height: H }, defs);
      el('rect', { x: 0, y: 0, width: SVG_W, height: H, fill: 'url(#fade_' + leaf.key + ')' }, stencil);
      el('path', { d: ribbonPath(r.pts), fill: 'url(#hatch)', mask: 'url(#stencil_' + leaf.key + ')', 'pointer-events': 'none', 'class': 'hatch' }, group);
    }

    // a white dot on the ribbon wherever a real survey count exists
    if (leaf.pop) {
      leaf.pop.surveys.forEach(function (year) {
        const x = X.xCE(year);
        const y = M.ribbonAt(r, x).y;   // the model can tell you where the center line is at any x
        el('circle', { cx: f1(x), cy: f1(y), r: 3.1, fill: PAL.surveyFill, stroke: PAL.surveyStroke, 'stroke-width': 1.5,
          'pointer-events': 'none', 'class': 'survey-dot' }, group);
      });
    }
  });

  // ---------- R5: marks that need a legend ----------
  // A rule of thumb, NOT a per-species finding: the likely main driver of loss for each extinct lineage.
  const DRIVER = {
    malaria: { label: 'malaria', color: PAL.driver.malaria },
    predators: { label: 'predators', color: PAL.driver.predators },
    habitat: { label: 'habitat loss', color: PAL.driver.habitat },
    historical: { label: 'earlier losses', color: PAL.driver.historical },
    unknown: { label: 'unknown', color: PAL.driver.unknown }
  };
  const MALARIA_FROM = 1890;   // lost in or after this year -> assume malaria
  const DRIVER_OVERRIDE = {    // the few species with a documented cause that differs from the date rule
    Melamprosops_phaeosoma: 'habitat',
    Rhodacanthis_flaviceps: 'habitat', Rhodacanthis_palmeri: 'habitat', Chloridops_kona: 'habitat',
    Psittirostra_psittacea: 'predators', Akialoa_lanaiensis: 'predators', Himatione_fraithii: 'habitat'
  };

  function driverOf(leaf) {
    if (leaf.extant) return null;
    if (leaf.undated) return 'unknown';
    if (DRIVER_OVERRIDE[leaf.key]) return DRIVER_OVERRIDE[leaf.key];
    return leaf.endYear >= MALARIA_FROM ? 'malaria' : 'historical';
  }

  M.leaves.forEach(function (leaf) {
    const group = labelOf[leaf.key];
    const driver = driverOf(leaf);
    const color = driver ? DRIVER[driver].color : ERA_COLOR.present;   // blue dot = still alive
    el('circle', { cx: LABEL_X - 15, cy: leaf.y, r: 4.4, fill: color, 'class': 'driver-dot' }, group);
    if (leaf.species.declared_extinct_2023) {
      el('circle', { cx: LABEL_X - 15, cy: leaf.y, r: 9, fill: 'none', stroke: PAL.ring, 'stroke-width': 1.9, 'class': 'ring' }, group);
      group.querySelector('.sp-sub').classList.add('decl');   // the year turns red too
    }
  });

  // ---------- legend: plain HTML in the sidebar; its era buttons are also the era filter (R6 below) ----------
  const eraCount = {};
  M.leaves.forEach(function (l) { eraCount[l.era] = (eraCount[l.era] || 0) + 1; });
  function swatch(color) { return '<span class="sw" style="background:' + color + '"></span>'; }
  function eraButton(era, text) {
    return '<button class="era-btn" type="button" data-era="' + era + '" aria-pressed="true">' + swatch(ERA_COLOR[era]) + text +
      '<em>' + (eraCount[era] || 0) + '</em></button>';
  }
  const widthKey = [[100, '100'], [1000, '1,000'], [1e4, '10,000'], [1e5, '100,000'], [1e6, '1 million']].map(function (s) {
    // the model's own birds-to-pixels function, so the key cannot drift from the chart
    return '<span class="wk"><i style="height:' + M.W(s[0]).toFixed(1) + 'px;background:' + ERA_COLOR.present + '"></i>' + s[1] + '</span>';
  }).join('');
  const driverKey = ['malaria', 'predators', 'habitat', 'historical', 'unknown'].map(function (key) {
    return '<span><i style="background:' + DRIVER[key].color + '"></i>' + DRIVER[key].label + '</span>';
  }).join('');
  document.getElementById('legend').innerHTML =
    '<p class="lg-line"><b>Width</b> is the population (log scale, surveyed or guessed).</p>' +
    '<div class="wkey">' + widthKey + '</div>' +
    '<p class="lg-line"><b>Color</b> is when a lineage was lost. Click one to filter the branches.</p>' +
    '<div class="eras">' + eraButton('present', 'Alive today (extant)') + eraButton('edge', 'Extinct 1900 or later') +
      eraButton('historic', 'Extinct 1500–1899') + eraButton('prehistoric', 'Extinction undated') + '</div>' +
    '<p class="lg-line">' + swatch(STEM.fill) + '<b>Shared ancestry.</b> A ribbon starts thin, widens as the group radiates (<em>modeled</em>), and tapers to a point at extinction.</p>' +
    '<p class="lg-line"><span class="sw" style="background:repeating-linear-gradient(45deg,' + ERA_COLOR.prehistoric + ' 0 3px,rgba(255,255,255,.6) 3px 5px)"></span>' +
      'Hatched: no DNA, so where it branches off the tree is a guess.</p>' + 
    '<p class="lg-line">† with no year: the extinction date is unknown, and the ribbon end is a distributed placeholder.</p>' + 
    '<p class="lg-line">A ringed dot beside a name shows it was declared extinct in 2023. A white dot is a survey count.</p>' +
    '<p class="lg-line">The color of the dot beside a name is the likely main driver of loss:</p>' +
    '<div class="lg-line dots">' + driverKey + '</div>';

  // ---------- hover: highlight a lineage ----------
  function ancestryKeys(n) {   // the node and every ancestor, stopping before the Carpodacus root
    const keys = [];
    for (let x = n; x && x.key !== 'carpodacus'; x = x.parent) keys.push(x.key);
    return keys;
  }

  function descendantKeys(n) {
    let keys = [n.key];
    if (!n.isLeaf) {
      n.children.forEach(function (kid) { keys = keys.concat(descendantKeys(kid)); });
    }
    return keys;
  }

  let reapplyFocus = null;   // story.js registers a function that restores the current step's dimming
  function highlight(n) {   // highlight(null) clears
    const keep = {};
    if (n) {
      ancestryKeys(n).concat(descendantKeys(n)).forEach(function (key) { keep[key] = true; });
    }
    Object.keys(partsOf).forEach(function (key) {
      partsOf[key].forEach(function (element) {
        element.classList.toggle('dim', n !== null && !keep[key]);
      });
    });
    if (n === null && reapplyFocus) reapplyFocus();   // leaving a ribbon must not lose the step's focus
  }

  svg.querySelectorAll('.ribbon').forEach(function (group) {
    const n = M.treeNodes[group.getAttribute('data-key')];
    group.addEventListener('mouseenter', function () { highlight(n); });
    group.addEventListener('mouseleave', function () { highlight(null); });
  });

  // ---------- tooltip ----------
  function esc(s) {   // data goes into innerHTML, so & and < must be escaped
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  function row(label, value) {
    return '<div class="tt-row"><span class="tt-k">' + label + '</span> ' + esc(value) + '</div>';
  }
  function leavesUnder(n) {
    if (n.isLeaf) return [n];
    let out = [];
    n.children.forEach(function (kid) { out = out.concat(leavesUnder(kid)); });
    return out;
  }

  function speciesTip(n) {
    const sp = n.species;
    let status = 'EXTINCT ' + sp.extinction_year;
    if (n.extant) status = 'EXTANT';
    if (n.undated) status = 'EXTINCTION UNDATED †';
    const html = [];
    const photo = window.HC_PHOTOS && window.HC_PHOTOS.files[sp.key];   // photos.js: a few species have one of the author's photos
    if (photo) {
      html.push('<figure class="tt-photo"><img src="' + esc(window.HC_PHOTOS.base + photo) + '" alt="' + esc(sp.common_name) +
        '" width="296" height="222"><figcaption class="tt-cap">' + esc(window.HC_PHOTOS.credit) + '</figcaption></figure>');
    }
    html.push('<div class="tt-name">' + esc(sp.common_name) + '</div>');
    html.push('<div class="tt-sci">' + esc(sp.key.replace(/_/g, ' ')) + '</div>');
    html.push('<span class="tt-flag" style="background:' + ERA_COLOR[n.era] + '">' + status + '</span>');
    if (sp.declared_extinct_2023) html.push('<span class="tt-flag" style="background:' + PAL.ring + '">DELISTED IN 2023</span>');
    if (sp.has_dna === 'no') html.push('<span class="tt-flag" style="background:#334155">NO DNA (branch points guessed)</span>');
    html.push(row('Branch', 'split ≈' + n.birth.toFixed(1) + ' mya'));
    if (n.extant && n.pop) html.push(row('Population', '≈' + Math.round(n.nowN).toLocaleString('en-US') + ' birds'));
    if (!n.extant && !n.pop) html.push(row('Population', 'unknown; ribbon width is an assumed "' + sp.peak_tier + '" tier'));
    html.push(row('Range', sp.range));
    const driver = driverOf(n);
    if (driver) html.push(row('Likely driver', DRIVER[driver].label));
    if (sp.extinction_caveat) html.push(row('Note', sp.extinction_caveat));
    return html.join('');
  }

  function cladeTip(n) {
    const all = leavesUnder(n);
    const alive = all.filter(function (leaf) { return leaf.extant; }).length;
    return '<div class="tt-name">' + esc(n.label || n.key) + '</div>' +
      row('Lineages', all.length + ' (' + alive + ' survive, ' + (all.length - alive) + ' extinct)') +
      row('Splits into its branches', '≈' + n.t.toFixed(1) + ' mya');
  }

  const tip = document.getElementById('tooltip');
  function showTip(e, html) {
    tip.innerHTML = html;
    tip.style.opacity = '1';
    let x = e.clientX + 14;
    let y = e.clientY + 14;
    if (x + tip.offsetWidth > window.innerWidth - 8) x = e.clientX - tip.offsetWidth - 14;    // flip near the edges
    if (y + tip.offsetHeight > window.innerHeight - 8) y = e.clientY - tip.offsetHeight - 14;
    tip.style.left = Math.max(4, x) + 'px';
    tip.style.top = Math.max(4, y) + 'px';
  }

  svg.querySelectorAll('.ribbon').forEach(function (group) {
    const n = M.treeNodes[group.getAttribute('data-key')];
    group.addEventListener('mousemove', function (e) { showTip(e, n.isLeaf ? speciesTip(n) : cladeTip(n)); });
    group.addEventListener('mouseleave', function () { tip.style.opacity = '0'; });
  });

  // ---------- R6: controls ----------
  const eraOn = { prehistoric: true, historic: true, edge: true, present: true };

  function applyFilter() {
    M.leaves.forEach(function (leaf) {
      const display = eraOn[leaf.era] ? '' : 'none';
      partsOf[leaf.key].forEach(function (element) { element.style.display = display; });
    });
  }

  document.querySelectorAll('.era-btn').forEach(function (button) {
    button.addEventListener('click', function () {
      const era = button.getAttribute('data-era');
      eraOn[era] = !eraOn[era];
      button.setAttribute('aria-pressed', String(eraOn[era]));
      applyFilter();
    });
  });

  // ---------- what the story layer (story.js) needs from the drawing ----------
  window.HC_CHART = { M: M, X: X, svg: svg, stage: stage, defs: defs, el: el, txt: txt, params: params, PAL: PAL,
    H: H, SVG_W: SVG_W, LABEL_X: LABEL_X, AXIS_Y: AXIS_Y, AXIS_TOP: TAB_TOP, PANEL_TOP: PANEL_TOP, PANEL_H: PANEL_H,
    groups: { rib: gRib, nodes: gNodes, glyph: gGlyph, lab: gLab, guide: gGuide, over: gOver },
    gAxis: gAxis, partsOf: partsOf, ancestryKeys: ancestryKeys, leavesUnder: leavesUnder, msGroups: msGroups,
    placeBreakLabel: placeBreakLabel, onClear: function (fn) { reapplyFocus = fn; } };

  // ---------- (the story, the camera and the time-lapse live in story.js) ----------

  const ERA_LABEL = { prehistoric: 'prehistoric', historic: 'historical', edge: 'edge of extinction', present: 'extant' };

  // get(leaf) returns the sortable value: a number, a string, or null when there is none
  const COLUMNS = [
    { title: 'Species', get: function (n) { return n.species.common_name; } },
    { title: 'Status', get: function (n) { return n.extant ? 'extant' : ERA_LABEL[n.era]; } },
    { title: 'Year lost', get: function (n) { return n.extant ? null : (n.undated ? 'undated' : n.endYear); } },
    { title: 'Birds now (approx.)', get: function (n) { return n.extant && n.pop ? Math.round(n.nowN) : null; },
      show: function (v) { return v.toLocaleString('en-US'); } },
    { title: 'DNA', get: function (n) { return n.species.has_dna; } },
    { title: 'Island', get: function (n) { return n.species.island; } },
    { title: 'Note', get: function (n) { return n.species.extinction_caveat || n.species.notes || null; } }
  ];
  let sortCol = 0;
  let sortDir = 1;

  function buildTable() {
    const col = COLUMNS[sortCol];
    const rows = M.leaves.slice();   // a copy: sorting must not reorder the model's own array
    rows.sort(function (p, q) {
      const a = col.get(p);
      const b = col.get(q);
      if (a === null && b === null) return 0;
      if (a === null) return 1;    // missing values always sort last
      if (b === null) return -1;
      if (typeof a === 'number' && typeof b === 'number') return (a - b) * sortDir;
      return String(a).localeCompare(String(b)) * sortDir;
    });

    let html = '<table class="dq"><thead><tr>';
    COLUMNS.forEach(function (c, i) {
      html += '<th data-col="' + i + '">' + c.title + (i === sortCol ? (sortDir > 0 ? ' ▲' : ' ▼') : '') + '</th>';
    });
    html += '</tr></thead><tbody>';
    rows.forEach(function (leaf) {
      html += '<tr>';
      COLUMNS.forEach(function (c) {
        const v = c.get(leaf);
        html += '<td>' + (v === null ? '—' : esc(c.show ? c.show(v) : v)) + '</td>';
      });
      html += '</tr>';
    });
    html += '</tbody></table>';

    const box = document.getElementById('dq-table');
    box.innerHTML = html;
    box.querySelectorAll('th').forEach(function (th) {
      th.addEventListener('click', function () {
        const i = Number(th.getAttribute('data-col'));
        sortDir = (i === sortCol) ? -sortDir : 1;   // same column again = reverse
        sortCol = i;
        buildTable();
      });
    });
  }

  const tableButton = document.getElementById('table-toggle');
  tableButton.addEventListener('click', function () {
    const open = tableButton.getAttribute('aria-pressed') !== 'true';
    tableButton.setAttribute('aria-pressed', String(open));
    tableButton.textContent = 'Data table: ' + (open ? 'shown' : 'hidden');
    document.getElementById('dq').hidden = !open;
    if (open) buildTable();
  });

})();
