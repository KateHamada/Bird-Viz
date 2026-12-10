const HCModel = (function () { // IIFE
    "use strict";

    let DEFAULTS = {
        pitch: 26, // vertical spacing between leaves in the tree
        topPad: 176, botPad: 70, // some top and bottom padding
        xOrigin: 30, // x of the stem origin, in pixels
        deepKnots: [[7.2, 0], [3.4, 470], [0.5, 1360]], // axis x-positions until 0.5Mya
        ceKnots: [[1000, 0], [1800, 0.30], [1950, 0.54], [2026, 1]], // human era axis x-positions
        deepEnd: 0.5, // end of the deep era
        breakGap: 112,
        humanWidth: 820,
        currentYear: 2026,
        // M3 knobs: ribbon width
        wMin: 1.2, wMax: 19, // hard limits for a ribbon's width (px)
        logLo: 1.7, logHi: 6.3, wLo: 2.5, wHi: 18.5, // width = f(log10 birds): 10^1.7 = 50 birds -> 2.5 px, 10^6.3 = 2 million -> 18.5 px
        tierN: { abundant: 4e5, common: 3e4, rare: 3e3, critical: 3e2 }, // assumed birds when a lineage has no population series
        // M4 knobs: the layout
        slotGap: 1.2, // gap between neighbouring leaves inside a stacked clade (px)
        phiPow: 1.5, // shape of the fan-out Phi(x)
        fullPastBreak: 380, // rows are fully reached this far past the axis break, so the fan keeps easing into the human epoch
        birthFrac: 0.6, // a lineage is born at this fraction of its full width and widens as the radiation fans out
        // M5 knobs: where ribbons end
        taperPx: 70, // an extinct ribbon thins out over its last taperPx pixels
        taperPow: 2, // taper curve: width factor (1 - s^p)^(1/p). 2 = a round nose (an ellipse), 1 = a straight wedge, higher = blunter
        undatedWindow: [1090, 1760], // undated subfossil lineages end somewhere inside this window (CE)
        // M6 knobs: ribbons
        leafHop: 340, // how long a species' S-curve is when it leaves a fork (px)
    }

    const clamp = (value, min, max) => (value < min ? min : (value > max ? max : value));
    const smooth = (value) => {
        value = clamp(value, 0, 1);
        return value * value * (3 - 2 * value); // smoothstep function
    }

    const build = (config) => {
        let cfg = {};
        Object.keys(DEFAULTS).forEach(key => cfg[key] = DEFAULTS[key]);

        // Import user/additional config and override defaults
        if (config) Object.keys(config).forEach(key => cfg[key] = config[key]);

        let out = { cfg: cfg };

        // BUILD STAGE: THE TREE
        let species = {}
        HC_NODES.forEach(node => {
            if (!species[node.key]) species[node.key] = node;
        })

        let treeNodes = {}
        const tn = (key) => {
            if (!treeNodes[key]) treeNodes[key] = 
                { key: key, 
                  children: [], 
                  parent: null, 
                  isLeaf: !!species[key], // booleanize, apparently
                  species: species[key] || null, 
                  label: null, 
                  t: null, 
                  ev: null };
            return treeNodes[key];
        }

        HC_EDGES.forEach(edge => {
            let parent = tn(edge.parent_key);
            let child = tn(edge.child_key);
            
            parent.children.push(child);
            child.parent = parent; // set parent reference for each node

            parent.t = parseFloat(edge.divergence_mya); // get split to pass onto children
            child.birth = parent.t;
            child.ev = edge.evidence;
            child.edge = edge;

            if (edge.child_label) child.label = edge.child_label;
        })

        const root = treeNodes.hc_ancestor;
        const stem = parseFloat(root.edge.divergence_mya)

        // Determine when/how a species ribbon ends
        const eraOf = (species) => {
            if (species.display_status === "extant") return "present"; 

            const extYear = parseInt(species.extinction_year || "1400", 10) // fallback
            if (extYear < 1500) return "prehistoric";
            if (extYear < 1900) return "historic";

            return "edge";
        }

        Object.keys(treeNodes).forEach(key => {
            let node = treeNodes[key];
            if (!node.isLeaf) return;
            
            const species = node.species;
            node.era = eraOf(species);
            node.extant = species.display_status === "extant";
            node.endYear = node.extant ? null : (species.extinction_year ? parseInt(species.extinction_year, 10) : null);
             // Undated nodes will be given an estimate
            node.undated = !node.extant && node.endYear == null;
        })

        // FOR Y AXIS: Stats including children nodes, ordering, y positions using pitch

        const stats = (node) => {
            if(node._stats) return node._stats;
            if (node.isLeaf) return (node._stats = 
                { leaves: 1, 
                  extant: node.extant ? 1 : 0, 
                  score: node.extant ? 3000 : (node.endYear || 1400) })

            let stat = { leaves: 0, extant: 0, sum: 0 };

            node.children.forEach(child => {
                const current = stats(child);
                
                stat.leaves += current.leaves;
                stat.extant += current.extant;
                stat.sum += current.score * current.leaves;
            })

            stat.score = stat.sum / stat.leaves;
            node._stats = stat;

            return stat;
        }

        let order, walk;

        (order = (node) => {
            if (node.isLeaf) return;

            node.children.forEach(order);
            node.children.sort((a, b) => {
                const aStat = stats(a);
                const bStat = stats(b);

                const aFraction = aStat.extant / aStat.leaves;
                const bFraction = bStat.extant / bStat.leaves;

                // Those with more extant species go first
                if (Math.abs(aFraction - bFraction) > 1e-9) return bFraction - aFraction; // prefer extant)
                
                // Next, those with later extinction years
                if (Math.abs(aStat.score - bStat.score) > 1e-9) return bStat.score - aStat.score;
                
                // Finally, those with more leaves
                return bStat.leaves - aStat.leaves;
            })
        })(root);

        // Retrieve leaf list for indexing
        let leaves = [];
        (walk = (node) => {
            if (node.isLeaf) leaves.push(node);
            node.children.forEach(walk);
        })(root);

        // Assign indexes
        leaves.forEach((node, index) => {
            node.idx = index;
        })

        // We now have the order, but not the y positions based on it
        // One row per leaf - add extra space when sister species split a long time ago
        // So, get the age of the lowest common ancestor:
        const lcaAge = (a, b) => {
            let ancestor = {}
            for (let node = a.parent; node; node = node.parent) {
                ancestor[node.key] = node;
            }
            for (let node = b.parent; node; node = node.parent) {
                if (ancestor[node.key]) return node.t;
            }
            return 0; // fallback - should not happen in a valid tree
        }

        // Extra space for old divergence
        const LCA_EXTRA = (t) => {
            return t >= 4.0 ? 
                     26 : t >= 3.0 ? 
                     16 : t >= 2.4 ? 
                     9 : t >= 1.8 ? 
                     4 : 0;
        }

        let initY = cfg.topPad;
        leaves.forEach((node, index) => {
            // Assign y position based on index and LCA with previous leaf
            if (index > 0) initY += cfg.pitch + LCA_EXTRA(lcaAge(node, leaves[index - 1]));

            node.y = initY;
        })

        // Final height: top pad, plus pitch * leaves, plus bottom pad
        const yTop = leaves[0].y;
        const yBottom = leaves[leaves.length - 1].y;
        const HCanvas = yBottom + cfg.botPad;

        out.treeNodes = treeNodes;
        out.root = root;
        out.stem = stem;
        out.leaves = leaves;
        out.yTop = yTop;
        out.yBottom = yBottom;
        out.HCanvas = HCanvas;


        /* Let us now concern ourselves with the x axis. */

        // DEEP TIMESCALE POSITIONING //

        // Get x pos. from age (Mya)
        const deepKnots = cfg.deepKnots;
        const xDeep = (age) => {
            if (age >= deepKnots[0][0]) 
                return cfg.xOrigin + deepKnots[0][1] - (age - deepKnots[0][0]) * ((deepKnots[1][1] - deepKnots[0][1]) / (deepKnots[0][0] - deepKnots[1][0])); 

            for (let i = 0; i < deepKnots.length - 1; i++) {
                if (age >= deepKnots[i + 1][0]) {   // age lies in segment i: a straight line between two knots
                    const frac = (deepKnots[i][0] - age) / (deepKnots[i][0] - deepKnots[i + 1][0]);   // 0 at the older knot, 1 at the younger knot
                    return cfg.xOrigin + deepKnots[i][1] + frac * (deepKnots[i + 1][1] - deepKnots[i][1]);
                }   
            }
            const j = deepKnots.length - 1;
            return cfg.xOrigin + deepKnots[j][1] + (deepKnots[j][0] - age) * ((deepKnots[j][1] - deepKnots[j - 1][1]) / (deepKnots[j - 1][0] - deepKnots[j][0]));
        }

        const deepEnd = xDeep(cfg.deepEnd);
        const humanOrigin = deepEnd + cfg.breakGap; 
        const humanEnd = humanOrigin + cfg.humanWidth;

        // HUMAN TIMESCALE POSITIONING //

        // Get x pos. from year
        const ceKnots = cfg.ceKnots;
        const xCE = (year) => {
            if (year <= ceKnots[0][0]) return humanOrigin;

            for (let i = 0; i < ceKnots.length - 1; i++) {
                if (year <= ceKnots[i + 1][0]) {
                    const frac = (year - ceKnots[i][0]) / (ceKnots[i + 1][0] - ceKnots[i][0]);   // 0 at the older knot, 1 at the younger knot
                    return humanOrigin + cfg.humanWidth * (ceKnots[i][1] + frac * (ceKnots[i + 1][1] - ceKnots[i][1]));
                }
            }

            return humanEnd; // beyond last knot
        }

        // Opposite of xCE: get year from x pos.
        const yearOfX = (x) => {
            // get fractional position of x along the human epoch axis
            const frac = clamp((x - humanOrigin) / cfg.humanWidth, 0, 1);

            // interpolate between the knots to get year
            for (let i = 0; i < ceKnots.length - 1; i++) {
                if (frac <= ceKnots[i + 1][1]) {

                    // t is the fractional position along the segment from knot i to knot i+1
                    const t = (frac - ceKnots[i][1]) / (ceKnots[i + 1][1] - ceKnots[i][1]);   // 0 at the older knot, 1 at the younger knot
                    // initial year + fraction of segment * segment length = year at point x
                    return ceKnots[i][0] + t * (ceKnots[i + 1][0] - ceKnots[i][0]);
                }
            }
            return ceKnots[ceKnots.length - 1][0];
        }

        // Add x position parameters/methods to model
        const X_NOW = xCE(cfg.currentYear)
        out.X = {
            xDeep: xDeep,
            xCE: xCE,
            yearOfX: yearOfX,
            humanOrigin: humanOrigin,
            humanEnd: humanEnd,
            X_NOW: X_NOW,
            deepEnd: deepEnd
        }

        // ---------- M3: ribbon widths ----------

        // Width in pixels for N birds: a straight line in log10(N), clamped between wMin and wMax.
        // log10 counts the zeros (50 -> 1.7, 500 -> 2.7, 5000 -> 3.7), so every x10 in birds adds the same width.
        const W = (N) => {
            if (N <= 0) return 0;
            const u = (Math.log(N) / Math.LN10 - cfg.logLo) / (cfg.logHi - cfg.logLo); // 0 at logLo (50 birds), 1 at logHi (2 million)
            return clamp(cfg.wLo + (cfg.wHi - cfg.wLo) * u, cfg.wMin, cfg.wMax);
        }

        // Per leaf: its full width (w0), its bird count in any year (nAt), and its count and width today
        leaves.forEach(leaf => {
            const pop = HC_POP[leaf.key] || null; // a population series: the 17 living lineages only
            leaf.pop = pop;
            leaf.baseN = pop ? pop.anchors[0][1] : (cfg.tierN[leaf.species.peak_tier] || cfg.tierN.rare);
            leaf.w0 = W(leaf.baseN);

            // Between two anchors, interpolate the LOGARITHM of the count, eased with a smoothstep
            leaf.nAt = (year) => {
                if (!pop) return leaf.baseN;
                const a = pop.anchors;
                if (year <= a[0][0]) return a[0][1];
                for (let i = 0; i < a.length - 1; i++) {
                    if (year <= a[i + 1][0]) {
                        const u = smooth((year - a[i][0]) / (a[i + 1][0] - a[i][0]));
                        // Math.max(..., 0.5): log(0) is -Infinity
                        return Math.exp(Math.log(Math.max(a[i][1], 0.5)) * (1 - u) + Math.log(Math.max(a[i + 1][1], 0.5)) * u);
                    }
                }
                return a[a.length - 1][1];
            }

            leaf.nowN = leaf.extant ? leaf.nAt(cfg.currentYear) : 0;
            leaf.wNow = leaf.extant ? W(leaf.nowN) : 0;
        })
        out.W = W;

        // ---------- M4: the layout ----------

        // 4a. The stack: all ribbons edge to edge, so a clade's width is exactly its leaves' widths added up
        const leafCount = leaves.length;
        const widthBefore = []; // widthBefore[i] = total width of leaves 0..i-1 (a running total)
        let widthTotal = 0;
        leaves.forEach((leaf, index) => {
            widthBefore[index] = widthTotal;
            widthTotal += leaf.w0;
        })

        const cover = (node) => {
            // a node covers leaves i0..i1; its width S is a difference of two running totals
            if (node.isLeaf) {
                node.i0 = node.i1 = node.idx;
                node.S = node.w0;
                node.cnt = 1;
                node.H = node.w0;
                return;
            }
            node.children.forEach(cover);
            node.i0 = node.children[0].i0;
            node.i1 = node.children[node.children.length - 1].i1;
            node.S = widthBefore[node.i1] + leaves[node.i1].w0 - widthBefore[node.i0];
            node.cnt = node.i1 - node.i0 + 1;
            node.H = node.S + cfg.slotGap * (node.cnt - 1); // S plus the gaps between leaves: still a width (called H for historical reasons)
        }
        cover(root);
        const rootCenter = (yTop + yBottom) / 2; // the stack is centred on the middle of the rows

        // 4b. The rows: each lineage on its own row (y from M1). A clade sits at the width-weighted
        //     mean of its children's rows, kept inside the rows it covers
        const span = (node) => {
            if (node.isLeaf) { node.spanTop = node.y; node.spanBot = node.y; return; }
            node.children.forEach(span);
            node.spanTop = node.children[0].spanTop;
            node.spanBot = node.children[node.children.length - 1].spanBot;
        }
        span(root);

        const rows = (node) => {
            if (node.isLeaf) { node.rr = node.y; return; }
            node.children.forEach(rows);

            let weighted = 0, total = 0;
            node.children.forEach(child => { weighted += child.H * child.rr; total += child.H; })
            const mean = weighted / total;

            const low = node.spanTop - cfg.pitch / 2 + node.H / 2 + 2;
            const high = node.spanBot + cfg.pitch / 2 - node.H / 2 - 2;
            node.rr = low <= high ? clamp(mean, low, high) : (node.spanTop + node.spanBot) / 2;
        }
        rows(root);

        // 4c. The blend: y(x) = (1 - Phi) * stack + Phi * rows. Phi rises from 0 at the root's split to 1 a little past the axis break
        const xRoot = xDeep(root.t);
        const xFull = humanOrigin + cfg.fullPastBreak; // positions finish easing here
        const xGrown = humanOrigin - 50;               // widths finish growing here, before the break
        const ease = (x, xEnd) => smooth(Math.pow(clamp((x - xRoot) / (xEnd - xRoot), 0, 1), cfg.phiPow));
        const Phi = (x) => ease(x, xFull);   // positions: from the stack to the rows
        const PhiG = (x) => ease(x, xGrown); // widths: from born-small to full width

        const growth = (x) => cfg.birthFrac + (1 - cfg.birthFrac) * PhiG(x); // 0.6 at the root, 1 before the break
        const HAt = (node, x) => growth(x) * node.S + cfg.slotGap * (node.cnt - 1); // width of a node's ribbon at x
        const ccAt = (node, x) => { // the centre y of a node in the stack at x (every ribbon edge to edge, before any blending)
            const g = growth(x);
            const top = rootCenter - (g * widthTotal + cfg.slotGap * (leafCount - 1)) / 2;
            return top + g * widthBefore[node.i0] + cfg.slotGap * node.i0 + HAt(node, x) / 2;
        }
        const fam = (node, x) => { // where a node's ribbon is at x: a blend of its place in the stack and on the rows
            const f = Phi(x);
            return (1 - f) * ccAt(node, x) + f * node.rr;
        }

        out.X.xRoot = xRoot;
        out.X.xFull = xFull;
        out.Phi = Phi;
        out.fam = fam;

        // ---------- M5: where ribbons end ----------

        // 5a. Undated (subfossil) lineages have no extinction year: spread their end years over a window with the
        //     golden ratio so they don't line up. A display placeholder, not an estimate.
        const GOLD = 0.6180339887;
        leaves.filter(leaf => leaf.undated).forEach((leaf, i) => {
            const fraction = (i * GOLD) % 1;
            leaf.endYear = Math.round(cfg.undatedWindow[0] + fraction * (cfg.undatedWindow[1] - cfg.undatedWindow[0]));
            leaf.endEstimated = true;
        })

        // 5b. Where each ribbon ends (x), and where its taper starts
        leaves.forEach(leaf => {
            leaf.endX = leaf.extant ? X_NOW : xCE(leaf.endYear);
            leaf.taperStartX = leaf.extant ? null : Math.max(humanOrigin - 20, leaf.endX - cfg.taperPx);
        })

        // 5c. A leaf ribbon's width at x
        const taper = (s) => Math.pow(1 - Math.pow(clamp(s, 0, 1), cfg.taperPow), 1 / cfg.taperPow); // 1 at s = 0, 0 at s = 1
        const leafWidth = (leaf, x) => {
            const g = growth(x);
            if (x < humanOrigin) return g * leaf.w0;                                    // deep-time panel: full width times growth
            if (leaf.extant) return g * (leaf.pop ? W(leaf.nAt(yearOfX(x))) : leaf.w0); // survivors follow their population series
            if (x <= leaf.taperStartX) return g * leaf.w0;
            if (x >= leaf.endX) return 0;
            return g * leaf.w0 * taper((x - leaf.taperStartX) / (leaf.endX - leaf.taperStartX));
        }
        out.leafWidth = leafWidth;

        // ---------- M6: ribbons ----------

        // 6a. Forks: each internal node sits at its split time, on the blend
        const nodes = [];
        const ribbons = [];
        const place = (node) => {
            if (node.isLeaf) return;
            node.x = xDeep(node.t);
            node.cyDraw = fam(node, node.x);
            node.Hx = HAt(node, node.x);
            nodes.push(node);
            node.children.forEach(place);
        }
        place(root);

        // 6b. One ribbon: a centre line of [x, y, width] points every STEP px, from the parent's fork to the child's end
        const STEP = 4;
        const leavesUnder = (node, list = []) => {
            if (node.isLeaf) list.push(node);
            else node.children.forEach(child => leavesUnder(child, list));
            return list;
        }
        const addRibbon = (child, parent, hop) => {
            const x0 = parent.x;
            const slotY = parent.cyDraw + (ccAt(child, parent.x) - ccAt(parent, parent.x)); // the child's own slot on the parent's fork
            const delta = slotY - fam(child, x0); // how far that slot is from where the child belongs on the fan
            const xEnd = child.isLeaf ? child.endX : xDeep(child.t);
            const pts = [];
            let x = x0, guard = 0;
            while (true) {
                const u = hop > 0 ? clamp((x - x0) / hop, 0, 1) : 1;
                const y = fam(child, x) + delta * (1 - smooth(u)); // the S-curve: start at the slot, settle onto the fan
                const w = child.isLeaf ? leafWidth(child, x) : HAt(child, x);
                pts.push([x, y, w]);
                if (x >= xEnd) break;
                x = Math.min(xEnd, x + STEP);
                if (++guard > 4000) break;
            }
            const ribbon = { key: child.key, node: child, parent: parent, isLeaf: child.isLeaf, x0: x0, x1: xEnd, pts: pts, hop: hop, slotY: slotY, delta: delta };
            ribbon.leaves = leavesUnder(child);
            ribbons.push(ribbon);
            child.ribbon = ribbon;
        }

        // 6c. All ribbons: walk the tree. Every ribbon bends along its whole segment, so a fork reads as one ribbon
        //     splitting. A clade bends all the way to its own fork, a species for leafHop px (it must still settle
        //     before the axis break).
        const walkRibbons = (node) => {
            if (node.isLeaf) return;
            node.children.forEach(child => {
                const x0 = node.x;
                const hop = child.isLeaf ? clamp(cfg.leafHop, 40, humanOrigin - 70 - x0) : Math.max(60, xDeep(child.t) - x0);
                addRibbon(child, node, hop);
                walkRibbons(child);
            })
        }
        walkRibbons(root);
        const trunk = { x0: xDeep(stem), x1: root.x, y: root.cyDraw, H: root.Hx }; // the founding lineage

        // 6d. Read a ribbon at any x (a straight line between its stored points)
        const ribbonAt = (ribbon, x) => {
            const pts = ribbon.pts, last = pts.length - 1;
            if (x <= pts[0][0]) return { y: pts[0][1], w: pts[0][2] };
            if (x >= pts[last][0]) return { y: pts[last][1], w: pts[last][2] };
            let i = Math.min(last - 1, Math.floor((x - pts[0][0]) / STEP));
            while (i > 0 && pts[i][0] > x) i--;
            while (i < last - 1 && pts[i + 1][0] < x) i++;
            const a = pts[i], b = pts[i + 1], t = (x - a[0]) / (b[0] - a[0] || 1);
            return { y: a[1] + (b[1] - a[1]) * t, w: a[2] + (b[2] - a[2]) * t };
        }

        out.nodes = nodes;
        out.ribbons = ribbons;
        out.trunk = trunk;
        out.ribbonAt = ribbonAt;

        return out;
    }

    return { build: build, DEFAULTS: DEFAULTS, clamp: clamp, smooth: smooth };
})();

if (typeof module !== "undefined") module.exports = HCModel; // keep web/node compatibility