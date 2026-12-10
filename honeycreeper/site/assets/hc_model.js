const HCModel = (function () { // IIFE
    "use strict";

    let DEFAULTS = {
        pitch: 26, // vertical spacing between leaves in the tree
        topPad: 176, botPad: 70, // some top and bottom padding
        xOrigin: 30, // x of the stem origin, in pixels
        deepKnots: [[7.2, 0], [3.4, 470], [0.5, 1360]], // axis x-positions until 0.5Mya
        ceKnots: [[1000, 0], [1800, 0.30], [1950, 0.54], [2026, 1]], // human era axis x-positions
        deepEnd: 0.5, // end of the deep era
        breakGap: 112, // width of time scale break zig-zag
        humanWidth: 820, // width of human epoch, in px
        currentYear: 2026, // should be static
        wMin: 1.2, wMax: 19, // width limits for any given ribbon
        logLo: 1.7, logHi: 6.3, // limit exponents for logarithmic normalization
        wLo: 2.5, wHi: 18.5, // widths at the logarithmic population limits
        // Below: assumed bird populations based on abundnace categories, when there is no data available
        tierN: {
            abundant: 4e5,
            common: 3e4,
            rare: 3e3,
            critical: 3e2
        },
        slotGap: 1.2, // leaf gap in px
        phiPow: 1.5, // ribbon fan-out parameter
        fullPastBreak: 380, // # of pixels to continue the fan through the axis break 
        birthFrac: 0.6, // fraction of a ribbon's full width before fanning out, controls the height
        taperPx: 70, // length of taper before a species disappears (for unsurveyed populations)
        taperPow: 2, // taper curve factor: higher is smoother (more blunt), lower is sharper
        undatedWindow: [1090, 1760], // window used to deterministically distribute undated species using the golden ratio 
        // the bar width used to be here, but I prefer the sleeker look without internal node bars;
        leafHop: 340 // length of a ribbon's curve after forking, in px—very impactful on the visualization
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

        // RIBBON WIDTH SCALING //

        // Calculate width based on population
        const popWidth = (pop) => {
            if (pop <= 0) return 0;

            // Normalize logarithmically to exponential bounds (~50 - ~2 million)
            const logScaleFrac = (Math.log10(pop) - cfg.logLo) / (cfg.logHi - cfg.logLo);
            
            // Scale to width value
            return clamp(cfg.wLo + (cfg.wHi - cfg.wLo) * logScaleFrac, cfg.wMin, cfg.wMax);
        }

        /* Now, for each leaf, get:
        - its full width
        - its bird count across the years
        - its current count/width
        */
       leaves.forEach(leaf => {
        const pop = HC_POP[leaf.key] || null; // only 17 have population values/categories
        
        // Assign to leaf: current population, population at base, and initial width
        leaf.pop = pop;
        leaf.baseN = pop ? pop.anchors[0][1] : (cfg.tierN[leaf.species.peak_tier] || cfg.tierN.rare);
        leaf.w0 = popWidth(leaf.baseN)

        // 
        leaf.nAt = (year) => {
            if (!pop) return leaf.baseN;
            
            const anchors = pop.anchors;
            if (year <= anchors[0][0]) return anchors[0][1];

            for (let i = 0; i < anchors.length - 1; i++) {
                if (year > anchors[i + 1][0]) continue; // move to the next segment if beyond next anchor

                // Interpolate between anchors[i] and anchors[i+1] with smoothstep
                const frac = smooth((year - anchors[i][0]) / (anchors[i + 1][0] - anchors[i][0]));
                
                const from = anchors[i][1];
                const to = anchors[i + 1][1];

                // The magic: logarithmic interpolaction *downward* using the progress fraction
                return from ** (1 - frac) * to ** frac;

            }
            // Beyond last anchor - return the top anchor value
            return anchors[anchors.length - 1][1];
        }

        leaf.nowN = leaf.extant ? leaf.nAt(cfg.currentYear) : 0; // population at current time
        leaf.wNow = leaf.extant ? popWidth(leaf.nowN) : 0; // width at current tim
       })

       out.W = popWidth;

       // RIBBON Y-POSITIONING //
       /* 
       This section contains several post-order traversal functions:
       - cover() to get the span and width for a node's children
       - span() to get the vertical span of a node's children
       - rows() to get the vertical row position accounting for the node's children
       */

       // First, get the cumulative width before each leaf:
       const widthBefore = []; // to offset, store the width of leaves 0...i-1 in [i]
       let widthTotal = 0;

       // Iterate through and build the array of prefix widths
       leaves.forEach((leaf, index) => {
           widthBefore[index] = widthTotal;
           widthTotal += leaf.w0;
       });

       // Traverse the tree (post-order) to calculate ribbon position and sizing
       const cover = (node) => {
        if (node.isLeaf) {
            // For leaves, the first/last child indices are the same as the leaf's index
            node.i0 = node.i1 = node.idx; 

            // The width is just the width of the leaf itself
            node.S = node.w0; 

            // The height, including spacing between ribbons (none because this is a leaf)
            node.H = node.w0;

            // Number of leaves in the subtree rooted at this node
            node.cnt = 1;
            return;
        }
        node.children.forEach(cover); // recurse first
        node.i0 = node.children[0].i0; // first leaf index
        node.i1 = node.children[node.children.length - 1].i1; // last leaf index
        // Here, the width span and height diverge:
        // Span is offset by the width before this node's first leaf (without the slot gap)
        node.S = widthBefore[node.i1] + leaves[node.i1].w0 - widthBefore[node.i0];
        node.cnt = node.i1 - node.i0 + 1; // leaves in subtree
        node.H = node.S + cfg.slotGap * (node.cnt - 1); // height with slot gap
       }
       cover(root); // traverse the whole tree to get ribbon spans and heights
       const rootCenter = (yTop + yBottom) / 2;

       const span = (node) => {
            if (node.isLeaf) {
                node.spanTop = node.y;
                node.spanBot = node.y;
                return;
            }
            node.children.forEach(span);
            node.spanTop = node.children[0].spanTop;
            node.spanBot = node.children[node.children.length - 1].spanBot;
       }
       span(root); // get the span of each node's children in y-axis

       const rows = (node) => {
        if (node.isLeaf) {
            node.rr = node.y; // row position
            return;
        }
        node.children.forEach(rows);

        let weighted = 0;
        let total = 0;
        node.children.forEach(child => {
            weighted += child.H * child.rr;
            total += child.H;
        })
        
        const mean = weighted / total;
        // offset from center by half height plus spacing
        const low = (node.spanTop) - (cfg.pitch / 2) + (node.H / 2) + 2;
        const high = (node.spanBot) + (cfg.pitch / 2) - (node.H / 2) - 2; 

        node.rr = low <= high ?
                  clamp(mean, low, high)
                  : (node.spanTop + node.spanBot) / 2; // fallback to center if invalid range (should not happen)
       }
       rows(root);

       // THE BLEND: Fan out ribbons //

       // Parameters
       const xRoot = xDeep(root.t); // x position of root stem
       const xFull = humanOrigin + cfg.fullPastBreak; // fan-out stops here
       const xGrown = humanOrigin - 50; // widths no longer grow from this point

       // The fan-out function (goes from 0 to 1)
       const ease = (x, xEnd) => smooth(Math.pow(clamp((x - xRoot) / (xEnd - xRoot), 0, 1), cfg.phiPow));
       const Phi = (x) => ease(x, xFull); // how much to fan out at a given x
       const PhiGrown = (x) => ease(x, xGrown); 

       // How much to grow at width x:
       // birthFrac at root, 1 before the timeline break
       const growth = (x) => cfg.birthFrac + (1 - cfg.birthFrac) * PhiGrown(x);
       
       // Next, the thickness at x based on growth and the node's span
       const HAt = (node, x) => growth(x) * node.S + cfg.slotGap * (node.cnt - 1);

       // Now, the center position of a node's ribbon at x (follows the fan-out)
       const centerAt = (node, x) => {
            const top = rootCenter - (growth(x) * widthTotal + cfg.slotGap * (leaves.length - 1)) / 2;
            return top + growth(x) * widthBefore[node.i0] + cfg.slotGap * node.i0 + HAt(node, x) / 2;
       }

       // Blend the center with the row pos. based on the fan-out
       // This is what ultimately determines the ribbon's y pos.
       const fam = (node, x) => {
            const f = Phi(x);
            return (1 - f) * centerAt(node, x) + f * node.rr; // blend between center and row position
       }

       out.X.xRoot = xRoot;
       out.X.xFull = xFull;
       out.Phi = Phi;
       out.fam = fam;

       // RIBBON END POSITIONS //

       // First: the distributed positions for undated species

       // AI suggests using the golden ratio to distribute species so they don't line up:
       const GOLD = 0.618033988749895; // phi - 1 (not that phi)
       leaves.filter(leaf => leaf.undated).forEach((leaf, index) => {
            const frac = (index * GOLD) % 1;
            leaf.endYear = Math.round(cfg.undatedWindow[0] + frac * (cfg.undatedWindow[1] - cfg.undatedWindow[0]))
            leaf.endEstimated = true;
       })

       // Next, the dated ribbon ends based on (x)
       leaves.forEach(leaf => {
            leaf.endX = leaf.extant ? X_NOW : xCE(leaf.endYear);
            // Taper starting x position for extinct species
            leaf.taperStartX = leaf.extant ? null : Math.max(humanOrigin - 20, leaf.endX - cfg.taperPx);
       })

       // (1 − s^p)^(1/p), where s is the fractional taper position, and p is the taper exponent
       const taper = (s) => Math.pow(1 - Math.pow(clamp(s, 0, 1), cfg.taperPow), 1 / cfg.taperPow);
       const leafWidth =  (leaf, x) => {
            const g = growth(x);
            if (x < humanOrigin || x <= leaf.taperStartX) return g * leaf.w0; // taper hasn't started yet
            // Extant width is based on population series/data:
            if (leaf.extant) return g * (leaf.pop ?
                                         popWidth(leaf.nAt(yearOfX(x)))
                                         : leaf.w0);

            if (x >= leaf.endX) return 0;
            // Tapered width = growth factor * width * taper factor (based on how far into the taper we are)
            return g * leaf.w0 * taper((x - leaf.taperStartX) / (leaf.endX - leaf.taperStartX));       
        }
        out.leafWidth = leafWidth;

        // FINAL MODEL STAGE: Ribbon center lines and widths //

        // Forks first:
        const nodes = [];
        const ribbons = [];
        
        // Post-order traversal to assign internal node x, y, and height
        const place = (node) => {
            if (node.isLeaf) return;

            node.x = xDeep(node.t); // x position of divergence (age)
            node.cyDraw = fam(node, node.x); // y position of divergence (row)
            node.Hx = HAt(node, node.x); // height at divergence

            nodes.push(node);
            node.children.forEach(place);
        }
        place(root);

        // Each ribbon gets [x, y, width] along every STEP (in px)
        // The AI's ribbonAt function and renderer handle everything in-between
        const STEP = 4;

        // Simple function to get all leaves under a given node (does not count internal nodes)
        const leavesUnder = (node, list = []) => {
            if (node.isLeaf) list.push(node);
            else node.children.forEach(child => leavesUnder(child, list));
            return list;
        }

        const addRibbon = (child, parent, hop) => {
            // Starting y pos. (slot) under parent's fork
            const slotY = parent.cyDraw + (centerAt(child, parent.x) - centerAt(parent, parent.x));
            // Distance to fan position
            const delta = slotY - fam(child, parent.x);

            const xEnd = child.isLeaf ?
                         child.endX
                         : (xDeep(child.t)); // x of child's fork

            const points = [];
            let x = parent.x; // Tally for appending x positions, different from starting x after loop
            let guard = 0; // AI suggested having a guard to prevent infinite loops (while true safety)

            // Loop to build ribbon points:
            while (true) {
                const frac = hop > 0 ? clamp((x - parent.x) / hop, 0, 1) : 1; // hop position
                const y = fam(child, x) + delta * (1 - smooth(frac)); // y now follows the curve
                const w = child.isLeaf ? leafWidth(child, x) : HAt(child, x); // width

                // Append centerline position and width for current x
                points.push([x, y, w]);
                
                // Move to next x-step for next iteration
                if (x >= xEnd) break;
                x = Math.min(xEnd, x + STEP); // don't go past xEnd, but step forward before that point
                if (++guard > 4000) break;
            }
            
            // Add ribbon to list for rendering:
            const ribbon = {
                key: child.key,
                node: child,
                parent: parent,
                isLeaf: child.isLeaf,
                x0: parent.x,
                x1: xEnd,
                pts: points,
                hop: hop,
                slotY: slotY,
                delta: delta
            }

            ribbon.leaves = leavesUnder(child);
            ribbons.push(ribbon);
            child.ribbon = ribbon;
        }

        // Now, we walk the tree to get all ribbons
        const walkRibbons = (node) => {
            if (node.isLeaf) return;
            node.children.forEach(child => {
                const x0 = node.x;

                /*
                A child's hop:
                - for leaves, clamp the base value of leafHop between 40 and an upper bound
                - for internal nodes, ensure their ribbons have a minimum distance (60px) over which they curve
                */
                const hop = child.isLeaf ?
                            clamp(cfg.leafHop, 40, humanOrigin - 70 - x0)
                            : Math.max(60, xDeep(child.t) - x0);
            
                // Assign the ribbon and continue traversal
                addRibbon(child, node, hop);
                walkRibbons(child);
            })
        }
        walkRibbons(root);
         // founding lineage gets a special trunk ribbon
        const trunk = {
            x0: xDeep(stem),
            x1: root.x,
            y: root.cyDraw,
            H: root.Hx
        };

        // Now, we need a way to get the ribbon at any x, not just the steps
        const ribbonAt = (ribbon, x) => {
            const points = ribbon.pts;
            const last = points.length - 1;

            // Before the first point, return the first point's values
            if (x <= points[0][0]) return { y: points[0][1], w: points[0][2] };

            // After the last point, the last point's values
            if (x >= points[last][0]) return { y: points[last][1], w: points[last][2] };

            // Now, we use a binary search to find the right segment
            let i = Math.min(last - 1, Math.floor((x - points[0][0]) / STEP));

            // Ensure i is within bounds
            while (i > 0 && points[i][0] > x) i--;
            while (i < last - 1 && points[i + 1][0] < x) i++;

            // Get the bounds for interpolation
            const a = points[i], b = points[i + 1], t = (x - a[0]) / (b[0] - a[0] || 1);
            
            // Calculate the linearly interpolated values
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