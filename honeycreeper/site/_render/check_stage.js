// site/_render/check_stage.js   (a test helper written by the assistant, not part of your model)
// Compares YOUR hc_model.js with the reference model (reference_model.js, next to this file), one stage at a time.
//   node.exe site/_render/check_stage.js              every stage; a stage you have not written yet is skipped
//   node.exe site/_render/check_stage.js 4            one stage
//   node.exe site/_render/check_stage.js all some\folder\copy_of_hc_model.js     test another copy of your model
// Run it from honeycreeper/. Each PASS or FAIL line is one check, and the numbers shown are the reference's.
// The reference is built with YOUR knob values, so tuning a knob never fails a check by itself.
// Names must be the ones in your model and in reference_model.js (treeNodes, children, species, humanOrigin, HCanvas ...).
const fs = require('fs');
const path = require('path');

const site = path.resolve(__dirname, '..');
Object.assign(global, new Function(fs.readFileSync(path.join(site, 'data.js'), 'utf8') + '; return { HC_NODES, HC_EDGES, HC_POP };')());
const stage = process.argv[2] || 'all';
const modelPath = path.resolve(process.argv[3] || path.join(site, 'assets', 'hc_model.js'));
const mine = require(modelPath);
const ref = require('./reference_model.js');

let failed = 0;
function check(name, ok, detail) {
  if (!ok) failed++;
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail === undefined || detail === '' ? '' : '   ' + detail));
}
const near = (a, b, tol = 1e-6) => Math.abs(a - b) < tol;   // false when either is missing (NaN), so a missing field fails
const where = (e) => (e.stack || '').split('\n').slice(1, 2).join('').trim();   // "at build (...hc_model.js:LINE:COL)"
const fmt = (v, d = 1) => Number(v).toFixed(d);
const missing = (o, names) => names.filter(n => o[n] === undefined);
function needs(what, o, names) {   // a clear message when your model lacks a name that reference_model.js has
  const gone = missing(o, names);
  if (gone.length) check(what + ' has ' + names.join(', '), false, 'missing: ' + gone.join(', ') + ' (spelled exactly like that, and returned by build())');
  return !gone.length;
}
function every(label, items, ok, why, note) {   // one check over many items; the first one that differs is reported
  const bad = items.find(it => !ok(it));
  check(label, bad === undefined, bad === undefined ? note : 'first difference at ' + bad + ': ' + why(bad));
}
const same = (label, items, mineOf, refOf, note, tol = 1e-6) =>
  every(label, items, it => near(mineOf(it), refOf(it), tol), it => 'yours ' + mineOf(it) + ', reference ' + refOf(it), note);

// the model has to build at all, with and without a config
let m;
try { m = mine.build(); check('build() with no argument runs', true); } catch (e) { check('build() with no argument runs', false, e.message + '  ' + where(e)); }
try {
  const o = mine.build({ pitch: 40 });
  check('a value passed to build({ ... }) replaces the default', o.cfg.pitch === 40, 'cfg.pitch is ' + o.cfg.pitch + ', want 40');
  if (!m) m = o;
} catch (e) { check('build({ ... }) runs', false, e.message + '  ' + where(e)); }
if (!m) { console.log('\nFix the error above first: nothing else can be checked until build() runs.'); process.exit(1); }

const c = m.cfg;
const knobs = {};
Object.keys(ref.DEFAULTS).forEach(k => { if (c[k] !== undefined) knobs[k] = c[k]; });   // a knob you have not written yet keeps the reference's value
const r = ref.build(knobs);
const rn = (k) => r.treeNodes[k], mn = (k) => m.treeNodes[k];

function stage1() {
  if (!needs('the model', m, ['treeNodes', 'root', 'stem', 'leaves', 'yTop', 'yBottom', 'HCanvas'])) return;
  const leaves = m.leaves;
  check('61 leaves', leaves.length === 61, 'yours ' + leaves.length);
  const forkCount = (n) => (n.children && n.children.length ? 1 + n.children.reduce((s, k) => s + forkCount(k), 0) : 0);
  check('44 forks under the root, each leaf with its species', forkCount(m.root) === 44 && leaves.every(n => n.species && n.species.key === n.key), 'yours ' + forkCount(m.root) + ' forks');
  check('the leaves are in the reference order (survivors first, then by clade and extinction year)', leaves.map(n => n.key).join() === r.leaves.map(n => n.key).join());
  const worst = leaves.reduce((w, n, i) => Math.max(w, Math.abs(n.y - r.leaves[i].y)), 0);
  check('every leaf row y matches the reference', worst < 1e-6, 'largest difference ' + worst.toFixed(3) + ' px');
  const count = (list, f) => list.filter(f).length;
  const eras = ['present', 'historic', 'edge', 'prehistoric'];
  check('lineages per era (present / historic / edge / prehistoric)', eras.every(e => count(leaves, n => n.era === e) === count(r.leaves, n => n.era === e)),
    'reference ' + eras.map(e => count(r.leaves, n => n.era === e)).join(' / '));
  check('undated lineages', count(leaves, n => n.undated) === count(r.leaves, n => n.undated), 'reference ' + count(r.leaves, n => n.undated));
  check('first row, last row, canvas height', near(m.yTop, r.yTop) && near(m.yBottom, r.yBottom) && near(m.HCanvas, r.HCanvas),
    'yours ' + [m.yTop, m.yBottom, m.HCanvas].join(' / ') + ', reference ' + [r.yTop, r.yBottom, r.HCanvas].join(' / '));
  check('the stem is about 7.2 million years old', typeof m.stem === 'number' && near(m.stem, r.stem), 'yours ' + m.stem);
}

function stage2() {
  if (!needs('the model', m, ['X']) || !needs('out.X', m.X, ['xDeep', 'xCE', 'yearOfX', 'humanOrigin', 'humanEnd', 'X_NOW', 'deepEnd'])) return;
  needs('the knobs (cfg)', c, ['xOrigin', 'deepKnots', 'ceKnots', 'deepEnd', 'breakGap', 'humanWidth', 'currentYear']);
  const X = m.X, R = r.X;
  const line = (f, xs) => 'reference ' + xs.slice(0, 3).map(x => f(x).toFixed(1)).join(', ') + ' ...';
  let xs = [8.0, 7.2, 5.3, 3.4, 2.0, 0.5, 0.2];
  same('xDeep(age) at 8.0 (older than the stem), 7.2, 5.3, 3.4, 2.0, 0.5, 0.2', xs, x => X.xDeep(x), x => R.xDeep(x), line(R.xDeep, xs));
  xs = [900, 1000, 1500, 1778, 1900, 1950, 2026, 2100];
  same('xCE(year) at 900 (before the panel), 1000, 1500, 1778, 1900, 1950, 2026, 2100', xs, x => X.xCE(x), x => R.xCE(x), line(R.xCE, xs));
  xs = [R.humanOrigin, R.xCE(1500), R.xCE(1900), R.X_NOW, R.humanEnd + 100];
  same('yearOfX(x) at the panel start, 1500, 1900, "now" and past the end', xs, x => X.yearOfX(x), x => R.yearOfX(x), line(R.yearOfX, xs));
  check('the deep panel ends at xDeep(deepEnd); the human panel starts breakGap later', near(X.deepEnd, R.deepEnd) && near(X.humanOrigin, R.humanOrigin),
    'yours ' + [X.deepEnd, X.humanOrigin].map(v => fmt(v)).join(' / ') + ', reference ' + [R.deepEnd, R.humanOrigin].map(v => fmt(v)).join(' / '));
  check('the human panel is humanWidth wide, and "now" sits at its right edge', near(X.humanEnd - X.humanOrigin, c.humanWidth) && near(X.X_NOW, R.X_NOW));
  check('yearOfX undoes xCE', [1000, 1500, 1900, 2000].every(y => near(X.yearOfX(X.xCE(y)), y)));
  if (/new Date\(/.test(fs.readFileSync(modelPath, 'utf8'))) {
    console.log('NOTE  currentYear comes from the clock (new Date()). It is 2026 today, but a model should give the same picture every day: write 2026.');
  }
}

function stage3() {
  const Ns = [0, 1, 50, 300, 1e4, 3e5, 2e6, 1e9];
  same('W(N) at 0, 1, 50, 300, 10 000, 300 000, 2 million, 1 billion', Ns, N => m.W(N), N => r.W(N), 'reference ' + Ns.map(N => r.W(N).toFixed(2)).join(' / '), 1e-9);
  const step = (a, b) => m.W(b) - m.W(a);
  check('every ten-fold increase in birds adds the same width (inside the clamp)', near(step(1e3, 1e4), step(1e4, 1e5), 1e-9), '+' + step(1e3, 1e4).toFixed(2) + ' px per factor of 10');
  const keys = r.leaves.map(n => n.key);
  const living = keys.filter(k => rn(k).extant);
  same('w0 (the full width) of all 61 leaves', keys, k => mn(k).w0, k => rn(k).w0, 'reference ' + keys.slice(0, 3).map(k => fmt(rn(k).w0, 2)).join(', ') + ' ... px', 1e-9);
  every('nowN and wNow (birds and width today) of the survivors', living, k => near(mn(k).nowN, rn(k).nowN) && near(mn(k).wNow, rn(k).wNow, 1e-9),
    k => 'yours ' + mn(k).nowN + ' birds / ' + mn(k).wNow + ' px, reference ' + rn(k).nowN + ' / ' + rn(k).wNow, '17 survivors');
  const years = [1900, 1956, 2012, 2026];
  same('nAt(year) for the ʻiʻiwi at 1900, 1956, 2012, 2026', years, y => mn('Drepanis_coccinea').nAt(y), y => rn('Drepanis_coccinea').nAt(y),
    'reference ' + years.map(y => Math.round(rn('Drepanis_coccinea').nAt(y)).toLocaleString('en-US')).join(' / ') + ' birds');
  const ak = mn('Oreomystis_bairdi');
  if (ak && ak.nAt) console.log('INFO  ʻakikiki on your scale: ' + [1900, 2018, 2021, 2023].map(y => Math.round(ak.nAt(y)).toLocaleString('en-US') + ' birds in ' + y + ' = ' + m.W(ak.nAt(y)).toFixed(1) + ' px').join('  ->  '));
}

function stage4() {
  if (!needs('out.X', m.X, ['xRoot', 'xFull'])) return;
  const X = m.X, R = r.X;
  check('xRoot (where the root splits) and xFull (where the rows are fully reached)', near(X.xRoot, R.xRoot) && near(X.xFull, R.xFull),
    'yours ' + fmt(X.xRoot) + ' / ' + fmt(X.xFull) + ', reference ' + fmt(R.xRoot) + ' / ' + fmt(R.xFull));
  const xs = [R.xRoot, (R.xRoot + R.humanOrigin) / 2, R.humanOrigin - 60, R.humanOrigin + 100, R.xFull, R.xFull + 80];
  same('Phi(x) at the root split, halfway to the break, just before it, just after it, at xFull and past it', xs, x => m.Phi(x), x => r.Phi(x),
    'reference ' + xs.map(x => r.Phi(x).toFixed(3)).join(' / '), 1e-9);
  const keys = r.leaves.map(n => n.key).concat(r.nodes.map(n => n.key));   // the 61 leaves and 44 forks under the root
  same('thickness S of all 105 nodes (a difference of two running totals)', keys, k => mn(k).S, k => rn(k).S, 'root S = ' + fmt(r.root.S, 2) + ' px (the sum of every w0)', 1e-9);
  same('full-grown height H (S plus slotGap for each gap between leaves)', keys, k => mn(k).H, k => rn(k).H, 'root H = ' + fmt(r.root.H, 2) + ' px', 1e-9);
  every('which leaves each node covers (i0, i1, cnt)', keys, k => ['i0', 'i1', 'cnt'].every(f => mn(k)[f] === rn(k)[f]),
    k => 'yours ' + ['i0', 'i1', 'cnt'].map(f => mn(k)[f]).join('/') + ', reference ' + ['i0', 'i1', 'cnt'].map(f => rn(k)[f]).join('/'), 'root covers leaves 0 to 60');
  every('the rows: spanTop, spanBot and rr of every node', keys, k => ['spanTop', 'spanBot', 'rr'].every(f => near(mn(k)[f], rn(k)[f], 1e-9)),
    k => 'yours ' + ['spanTop', 'spanBot', 'rr'].map(f => mn(k)[f]).join(' / ') + ', reference ' + ['spanTop', 'spanBot', 'rr'].map(f => rn(k)[f]).join(' / '), 'root rr = ' + fmt(r.root.rr, 2));
  const some = ['hc_ancestor', 'primary_clade', 'Drepanis_coccinea'].filter(k => rn(k));
  const xs5 = [R.xRoot, (R.xRoot + R.humanOrigin) / 2, R.humanOrigin - 60, R.humanOrigin + 100, R.xFull];
  const combos = some.flatMap(k => xs5.map(x => k + '@' + fmt(x)));
  const split = (s) => s.split('@');
  same('fam(node, x): the root, a clade and a leaf, at five x values', combos, s => m.fam(mn(split(s)[0]), +split(s)[1]), s => r.fam(rn(split(s)[0]), +split(s)[1]),
    'reference root at xRoot ' + fmt(r.fam(r.root, R.xRoot), 2) + ', at xFull ' + fmt(r.fam(r.root, R.xFull), 2), 1e-9);
}

function stage5() {
  const R = r.X;
  const keys = r.leaves.map(n => n.key);
  const gone = keys.filter(k => !rn(k).extant);
  same('endYear of every extinct lineage (its extinction year, or the estimate for undated ones)', gone, k => mn(k).endYear, k => rn(k).endYear, gone.length + ' extinct lineages');
  check('endEstimated is true for exactly the undated lineages', keys.every(k => !!mn(k).endEstimated === !!rn(k).endEstimated), 'reference ' + keys.filter(k => rn(k).endEstimated).length + ' of 61');
  same('endX of all 61 leaves (survivors end at "now")', keys, k => mn(k).endX, k => rn(k).endX, 'survivors end at X_NOW = ' + fmt(R.X_NOW), 1e-9);
  same('taperStartX of the extinct lineages (taperPx before the end, never left of the axis break)', gone, k => mn(k).taperStartX, k => rn(k).taperStartX, 'taperPx = ' + c.taperPx, 1e-9);
  const pick = [rn('Drepanis_coccinea'), rn('Oreomystis_bairdi'), r.leaves.find(n => !n.extant && !n.undated), r.leaves.find(n => n.undated), r.leaves[r.leaves.length - 1]].filter(Boolean);
  const combos = [];
  pick.forEach(n => [R.humanOrigin - 100, R.humanOrigin, R.humanOrigin + 60, n.endX - 100, n.endX - 70, n.endX - 35, n.endX - 1, n.endX].forEach(x => combos.push(n.key + '@' + x)));
  const split = (s) => s.split('@');
  same('leafWidth(leaf, x): five leaves at eight x values', combos, s => m.leafWidth(mn(split(s)[0]), +split(s)[1]), s => r.leafWidth(rn(split(s)[0]), +split(s)[1]), 'the ʻiʻiwi, the ʻakikiki, one dated and one undated extinction, the last leaf', 1e-9);
  const e = r.leaves.find(n => !n.extant && !n.undated);
  const xs = [e.endX - c.taperPx, e.endX - c.taperPx / 2, e.endX - 10, e.endX];
  console.log('INFO  ' + e.species.common_name + ' thins over its last ' + c.taperPx + ' px: ' + xs.map(x => 'x ' + fmt(x) + ' -> ' + m.leafWidth(mn(e.key), x).toFixed(2) + ' px').join('  |  '));
}

function stage6() {
  const mr = Object.fromEntries(m.ribbons.map(b => [b.key, b])), rr = Object.fromEntries(r.ribbons.map(b => [b.key, b]));
  const rkeys = Object.keys(rr);
  check('forks and ribbons: ' + r.nodes.length + ' and ' + r.ribbons.length + ' (one ribbon per edge except the trunk)', m.nodes.length === r.nodes.length && m.ribbons.length === r.ribbons.length,
    'yours ' + m.nodes.length + ' and ' + m.ribbons.length);
  const f = (o, k, field) => (o[k] ? o[k][field] : NaN);
  const fields = ['x0', 'x1', 'hop', 'slotY', 'delta'];
  every('start, end, hop and S-curve offset (x0, x1, hop, slotY, delta) of every ribbon', rkeys, k => fields.every(g => near(f(mr, k, g), f(rr, k, g), 1e-9)),
    k => 'yours ' + fields.map(g => fmt(f(mr, k, g), 2)).join(' / ') + ', reference ' + fields.map(g => fmt(f(rr, k, g), 2)).join(' / '), 'e.g. ' + fields.map(g => g + ' ' + fmt(rr[rkeys[0]][g], 1)).join(', '));
  const pointsDiff = (a, b) => {
    if (!a) return 'no ribbon with this key';
    if (a.pts.length !== b.pts.length) return a.pts.length + ' points, reference ' + b.pts.length;
    for (let i = 0; i < a.pts.length; i++) for (let j = 0; j < 3; j++) if (!near(a.pts[i][j], b.pts[i][j], 1e-6)) return 'point ' + i + ' [x, y, width] is [' + a.pts[i].map(v => fmt(v, 2)) + '], reference [' + b.pts[i].map(v => fmt(v, 2)) + ']';
    return null;
  };
  const total = r.ribbons.reduce((n, b) => n + b.pts.length, 0);
  every('every [x, y, width] point of every ribbon (' + total + ' points)', rkeys, k => pointsDiff(mr[k], rr[k]) === null, k => pointsDiff(mr[k], rr[k]), 'e.g. the ʻiʻiwi starts [' + rr.Drepanis_coccinea.pts[0].map(v => fmt(v, 2)) + ']');
  every('how many leaves hang under each ribbon', rkeys, k => mr[k] && mr[k].leaves && mr[k].leaves.length === rr[k].leaves.length, k => 'yours ' + (mr[k] && mr[k].leaves && mr[k].leaves.length) + ', reference ' + rr[k].leaves.length, '');
  const nodeKeys = r.nodes.map(n => n.key), mnodes = Object.fromEntries(m.nodes.map(n => [n.key, n]));
  every('forks: x, cyDraw and Hx of every internal node', nodeKeys, k => mnodes[k] && ['x', 'cyDraw', 'Hx'].every(g => near(mnodes[k][g], rn(k)[g], 1e-9)),
    k => 'yours ' + (mnodes[k] ? ['x', 'cyDraw', 'Hx'].map(g => fmt(mnodes[k][g], 2)).join(' / ') : 'missing') + ', reference ' + ['x', 'cyDraw', 'Hx'].map(g => fmt(rn(k)[g], 2)).join(' / '), '');
  if (needs('out', m, ['trunk', 'ribbonAt'])) {
    check('the trunk (x0, x1, y, H)', ['x0', 'x1', 'y', 'H'].every(g => near(m.trunk[g], r.trunk[g], 1e-9)), 'reference ' + ['x0', 'x1', 'y', 'H'].map(g => g + ' ' + fmt(r.trunk[g], 1)).join(', '));
    const at = (model, b) => model.ribbonAt(b, b.x0 + 0.37 * (b.x1 - b.x0));
    every('ribbonAt(ribbon, x): y and width of every ribbon 37% of the way along', rkeys, k => near(at(m, mr[k]).y, at(r, rr[k]).y, 1e-6) && near(at(m, mr[k]).w, at(r, rr[k]).w, 1e-6),
      k => 'yours y ' + fmt(at(m, mr[k]).y, 2) + ', width ' + fmt(at(m, mr[k]).w, 2) + '; reference ' + fmt(at(r, rr[k]).y, 2) + ', ' + fmt(at(r, rr[k]).w, 2), '');
  }
  // on your model alone: neighbouring species must not overlap anywhere along their length
  let clashes = 0, first = null, samples = 0;
  for (let i = 0; i < m.leaves.length - 1; i++) {
    const A = m.leaves[i].ribbon, B = m.leaves[i + 1].ribbon;
    if (!A || !B) continue;
    for (let x = Math.max(A.x0, B.x0); x <= Math.min(A.x1, B.x1); x += 3) {
      samples++;
      const a = m.ribbonAt(A, x), b = m.ribbonAt(B, x);
      if (b.y - b.w / 2 < a.y + a.w / 2 - 0.05) { clashes++; if (!first) first = m.leaves[i].key + ' and ' + m.leaves[i + 1].key + ' at x = ' + fmt(x); }
    }
  }
  check('no two neighbouring leaf ribbons overlap (sampled every 3 px, ' + samples + ' samples)', clashes === 0, clashes ? clashes + ' overlaps, first: ' + first + ' (is pitch smaller than the widest ribbon?)' : '');
}

const list = [
  [1, 'the tree and the rows', stage1, () => true, ''],
  [2, 'the two x axes', stage2, () => true, ''],
  [3, 'ribbon widths (the log scale)', stage3, () => typeof m.W === 'function', 'out.W'],
  [4, 'the layout (the stack, the rows, the blend)', stage4, () => typeof m.Phi === 'function' && typeof m.fam === 'function', 'out.Phi and out.fam'],
  [5, 'where ribbons end and how they thin', stage5, () => typeof m.leafWidth === 'function', 'out.leafWidth'],
  [6, 'the ribbons', stage6, () => Array.isArray(m.ribbons) && Array.isArray(m.nodes), 'out.nodes and out.ribbons'],
];
const chosen = stage === 'all' ? list : list.filter(s => String(s[0]) === stage);
if (!chosen.length) { console.log('\nNo check for stage ' + stage + ' (stages are 1 to 6, or "all").'); process.exit(1); }
const skipped = [];
chosen.forEach(([n, title, run, ready, marker]) => {
  console.log('\nStage ' + n + ': ' + title);
  if (!ready()) { console.log('NOTE  not written yet: your model does not return ' + marker + '. Skipped.'); skipped.push(n); return; }
  try { run(); } catch (e) { check('stage ' + n + ' runs without an error', false, e.message + '  ' + where(e)); }
});
if (failed) { console.log('\n' + failed + ' check(s) FAILED'); process.exit(1); }
if (stage !== 'all' && skipped.length) { console.log('\nStage ' + stage + ' is not written yet, so nothing was checked.'); process.exit(1); }
console.log('\nALL PASSED' + (skipped.length ? ' (stage' + (skipped.length > 1 ? 's ' : ' ') + skipped.join(', ') + ' not written yet)' : ''));
