// map.js: the one Avotrex map. Load AFTER common.js (it loads the CSV, builds the era
// slider, and calls drawMap below with all species and the species up to the chosen era).
//
// What it does:
//  - one marker per recorded lat/long. Before Present Day (era mode) it is a set of concentric
//    rings that grow as each era adds species; otherwise it is a pie chart. Markers with more
//    species are bigger.
//  - click a marker to fan its species out around it, one dot per species, each joined to the
//    marker by a line; hover a dot for its details, click a dot to highlight its card in #map-details
//  - while a location is open, every other marker fades back
//  - only one location is open at a time. Click the open marker (or its dark ring) again,
//    press Escape, or use the "Hide species ring" button to close it
//  - click an item in the legend to hide or show it (double-click to show only that item)
//  - the dropdown changes what the markers are colored by; the slider changes which eras are shown


const START_VIEW = { lat: 20.6, lon: -157.5, zoom: 1.1 };
const MAP_STYLE = 'carto-positron'; // light, muted basemap; 'white-bg' removes the map entirely
const MAP_FADE = 0.45;              // white veil over the basemap: 0 = none, 1 = fully white
const DIM_OPACITY = 0.15;           // how faint the other markers get while one location is open

const mapState = {
  colorBy: 'era',
  all: [],
  visible: [],
  cats: [],            // the legend items for the current colorBy
  hidden: new Set(),   // indexes into cats that the user hid via the legend
  selectedKey: null,   // the open location, "lat,long": its species are fanned out and listed in the panel
  focusSpecies: null,  // the species whose dot was clicked
  scrollToFocus: false,
  zoom: START_VIEW.zoom, // kept up to date from relayout events; the fan-out keeps a fixed size in pixels
  lastColorBy: null
};

const locKey = d => `${d.lat},${d.long}`;
const speciesName = d => d.species.replace(/_/g, ' ');
const CLICK_HINT = '<b>Click to see more information</b>'; // the second line of every hover label
const mean = list => list.reduce((a, b) => a + b, 0) / list.length;
const DIRECT_QUALITY_SOURCES = new Set(['Literature', 'Measured_skin']);

// ---------- helper: sample a color from FLIGHT_SCALE (0..1) ----------
function sampleFlightColor(val) {
  const v = Math.max(0, Math.min(1, val));
  if (!Array.isArray(FLIGHT_SCALE) || !FLIGHT_SCALE.length) return '#3b82f6';
  const stops = Array.isArray(FLIGHT_SCALE[0])
    ? FLIGHT_SCALE
    : FLIGHT_SCALE.map((c, idx) => [idx / (FLIGHT_SCALE.length - 1), c]);

  for (let i = 0; i < stops.length - 1; i++) {
    const [t0, c0] = stops[i];
    const [t1, c1] = stops[i + 1];
    if (v >= t0 && v <= t1) {
      return v - t0 < t1 - v ? c0 : c1;
    }
  }
  return stops[stops.length - 1][1];
}

// ---------- legend items for each color mode ----------
function buildCategories(all, colorBy) {
  if (colorBy === 'flight') {
    return ['Literature', 'Imputed'].map((t, i) => ({
      label: 'Flight: ' + t,
      match: d => d.flight_imputation_type === t,
      legendColor: t === 'Imputed' ? 'rgba(100, 149, 237, 0.45)' : 'rgba(100, 149, 237, 0.9)',
      sliceColor: species => sampleFlightColor(mean(species.map(d => d.flight_ability))),
      sliceOpacity: t === 'Imputed' ? 0.55 : 0.9,
      showscale: i === 0,
      note: g => (g.length > 1 ? `Mean flight ability: ${mean(g.map(d => d.flight_ability)).toFixed(2)}` : '')
    }));
  }

  if (colorBy === 'endemicity') {
    return ['insular', 'continental'].map(g => ({
      label: g,
      match: d => d.island_endemicity === g,
      legendColor: ENDEM_COLORS[g],
      sliceColor: () => ENDEM_COLORS[g],
      sliceOpacity: 0.88
    }));
  }

  // 'era' (default); eras with no species are left out
  return ERAS
    .map((era, i) => ({
      eraIndex: i,
      label: era.label,
      match: d => d.era === i,
      legendColor: era.color,
      sliceColor: () => era.color,
      sliceOpacity: 0.85,
      has: all.some(d => d.era === i)
    }))
    .filter(c => c.has);
}

// ---------- render either concentric RINGS or a PIE CHART to ImageData ----------
// selected: the open location gets a dark ring around it so it reads as the middle of the fan
function createMarkerImageData(slices, radius, mode, selected) {
  const dpr = window.devicePixelRatio || 1;
  const halo = selected ? 6 : 0;
  const pad = 2 + halo;
  const size = Math.ceil((radius + pad) * 2 * dpr);
  const cx = size / 2;
  const cy = size / 2;
  const r = radius * dpr;

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  const total = slices.reduce((sum, s) => sum + s.count, 0);
  if (total === 0) return { data: ctx.getImageData(0, 0, size, size), pixelRatio: dpr };

  if (selected) {
    ctx.beginPath();
    ctx.arc(cx, cy, r + halo * dpr, 0, Math.PI * 2);
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = '#111';
    ctx.fill();
    ctx.beginPath(); // white backing so the dark ring doesn't show through see-through slices
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#fff';
    ctx.fill();
  }

  if (mode === 'rings') {
    // Draw from outermost (latest era) to innermost (Prehistoric) so Prehistoric sits
    // in the center and each newer era forms a visible outer layer around it.
    const outerToInner = [...slices].reverse();

    outerToInner.forEach(slice => {
      const ringR = slice.radius * dpr;

      ctx.beginPath();
      ctx.arc(cx, cy, ringR, 0, Math.PI * 2);
      // Use solid/high-opacity fill so outer rings don't muddily blend with inner circles
      ctx.globalAlpha = 1;
      ctx.fillStyle = slice.color;
      ctx.fill();

      ctx.lineWidth = 1.2 * dpr;
      ctx.strokeStyle = '#333';
      ctx.stroke();
    });

    return { data: ctx.getImageData(0, 0, size, size), pixelRatio: dpr };
  }

  // Default: 'pie' mode
  if (slices.length === 1) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.globalAlpha = slices[0].opacity;
    ctx.fillStyle = slices[0].color;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.lineWidth = 1.2 * dpr;
    ctx.strokeStyle = '#333';
    ctx.stroke();
  } else {
    let startAngle = -Math.PI / 2;
    slices.forEach(slice => {
      const angle = (slice.count / total) * Math.PI * 2;
      const endAngle = startAngle + angle;

      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, r, startAngle, endAngle);
      ctx.closePath();

      ctx.globalAlpha = slice.opacity;
      ctx.fillStyle = slice.color;
      ctx.fill();

      ctx.globalAlpha = 1;
      ctx.lineWidth = 1 * dpr;
      ctx.strokeStyle = '#333';
      ctx.stroke();

      startAngle = endAngle;
    });
  }

  return { data: ctx.getImageData(0, 0, size, size), pixelRatio: dpr };
}

// ---------- sync markers onto Plotly's underlying MapLibre GL map ----------
function renderMapLibreMarkers(box, locationGroups) {
  const glMap = box?._fullLayout?.map?._subplot?.map;
  if (!glMap) return;

  const SOURCE_ID = 'avotrex-pie-source';
  const LAYER_ID = 'avotrex-pie-layer';

  const applyLayer = () => {
    if (glMap.getLayer(LAYER_ID)) glMap.removeLayer(LAYER_ID);
    if (glMap.getSource(SOURCE_ID)) glMap.removeSource(SOURCE_ID);

    const styleImages = glMap.listImages ? glMap.listImages() : [];
    styleImages.forEach(id => {
      if (id.startsWith('marker-')) glMap.removeImage(id);
    });

    const features = locationGroups.map((loc, idx) => {
      const selected = loc.key === mapState.selectedKey;
      const roundedSize = Math.round(loc.size);
      const iconId = `marker-${loc.mode}-${idx}-${loc.total}-${roundedSize}${selected ? '-open' : ''}`;
      const radius = roundedSize / 2;
      const { data, pixelRatio } = createMarkerImageData(loc.slices, radius, loc.mode, selected);
      if (!glMap.hasImage(iconId)) {
        glMap.addImage(iconId, data, { pixelRatio });
      }

      return {
        type: 'Feature',
        geometry: {
          type: 'Point',
          coordinates: [loc.long, loc.lat]
        },
        properties: {
          icon: iconId,
          key: loc.key
        }
      };
    });

    glMap.addSource(SOURCE_ID, {
      type: 'geojson',
      data: { type: 'FeatureCollection', features }
    });

    // while a location is open, every other marker fades back
    const iconOpacity = mapState.selectedKey
      ? ['case', ['==', ['get', 'key'], mapState.selectedKey], 1, DIM_OPACITY]
      : 1;

    // Put the markers just under Plotly's own traces (the hover layer and the fan-out), so the
    // fan-out lines and dots are drawn on top of the markers instead of being hidden by them.
    const firstTrace = (glMap.getStyle().layers || []).find(l => l.id.startsWith('plotly-trace-layer'));

    glMap.addLayer({
      id: LAYER_ID,
      type: 'symbol',
      source: SOURCE_ID,
      layout: {
        'icon-image': ['get', 'icon'],
        'icon-allow-overlap': true,
        'icon-ignore-placement': true
      },
      paint: { 'icon-opacity': iconOpacity }
    }, firstTrace ? firstTrace.id : undefined);
  };

  if (glMap.isStyleLoaded()) {
    applyLayer();
  } else {
    glMap.once('styledata', applyLayer);
  }
}

// ---------- the species at the open location ----------
// (the open location's species that are in the shown eras and legend items)
function speciesAtSelected() {
  const { selectedKey, visible, cats, hidden } = mapState;
  if (!selectedKey) return [];
  return visible.filter(d => locKey(d) === selectedKey && !hidden.has(cats.findIndex(c => c.match(d))));
}

function closeLocation() {
  mapState.selectedKey = null;
  mapState.focusSpecies = null;
  redrawMap();
}

// ---------- the clicked-location panel ----------
function showDetails() {
  const details = document.getElementById('map-details');
  if (!details) return;
  const species = speciesAtSelected();
  const scrollTop = details.scrollTop; // the panel is rebuilt below; keep the user's place in the list

  details.textContent = '';
  if (!species.length) {
    details.textContent = 'Click a marker to see the species at this location.';
    return;
  }

  const heading = document.createElement('h2');
  heading.textContent = `${species.length} species`;
  const hide = document.createElement('button');
  hide.type = 'button';
  hide.textContent = 'Hide species ring';
  hide.style.cssText = 'margin:0 0 8px;padding:2px 8px;font:inherit;font-size:.85rem;cursor:pointer;';
  hide.addEventListener('click', closeLocation);

  const list = document.createElement('ul');
  list.className = 'species-list';
  let focusCard = null;
  species.forEach(d => {
    const item = document.createElement('li');
    item.className = 'species-card';
    item.dataset.species = d.species;
    item.style.border = `2px solid ${ERAS[d.era].color}`;
    item.style.cursor = 'pointer';
    item.addEventListener('click', event => {
      if (event.target.closest('a')) return; // the card's own links still work
      mapState.focusSpecies = d.species;     // highlight this species' dot on the map
      redrawMap();
    });
    if (d.species === mapState.focusSpecies) {
      item.style.boxShadow = '0 0 0 3px #111'; // the species whose dot was clicked
      focusCard = item;
    }
    const name = document.createElement('strong');
    name.textContent = d.species.replace(/_/g, ' ');
    item.appendChild(name);
    [
      `${d.order} / ${d.family}`,
      `Status: ${d.status} (${ERAS[d.era].label})`,
      d.archipelago,
      `Flight ability: ${d.flight_ability} (${d.flight_imputation_type})`,
      `Body mass: ${d.body_mass.toFixed(1)} g (${d.body_imputation_type})`
    ].forEach(text => {
      const line = document.createElement('p');
      line.textContent = text;
      item.appendChild(line);
    });
    const directCount =
      (DIRECT_QUALITY_SOURCES.has(d.flight_imputation_type) ? 1 : 0) +
      (DIRECT_QUALITY_SOURCES.has(d.skin_imputation_type) ? 8 : 0) +
      (DIRECT_QUALITY_SOURCES.has(d.body_imputation_type) ? 1 : 0);
    const quality = document.createElement('p');
    quality.className = 'species-quality';
    const score = document.createElement('strong');
    score.textContent = `Data quality: ${directCount}/10 direct`;
    const qualityLink = document.createElement('a');
    qualityLink.href =
      `${window.AVOTREX_QUALITY_URL || 'species_quality.html'}?species=${encodeURIComponent(d.species)}`;
    qualityLink.textContent = 'View details →';
    const treeLink = document.createElement('a');
    treeLink.href =
      `${window.AVOTREX_TREE_URL || 'species_tree.html'}?species=${encodeURIComponent(d.species)}`;
    treeLink.textContent = 'Family tree →';
    const links = document.createElement('span');
    links.className = 'species-quality-links';
    links.append(qualityLink, treeLink);
    quality.append(score, links);
    item.appendChild(quality);
    const extraLinks = window.AVOTREX_SPECIES_LINKS;
    if (Array.isArray(extraLinks) && extraLinks.length) {
      const p = document.createElement('p');
      extraLinks.forEach((l, i) => {
        if (i) p.append(' · ');
        const a = document.createElement('a');
        a.href = l.url + '?species=' + encodeURIComponent(d.species);
        a.textContent = l.label;
        p.appendChild(a);
      });
      item.appendChild(p);
    }
    list.appendChild(item);
  });
  details.append(heading, hide, list);

  if (focusCard && mapState.scrollToFocus) focusCard.scrollIntoView({ block: 'nearest' });
  else details.scrollTop = scrollTop;
  mapState.scrollToFocus = false;
}

// ---------- the fan-out: one dot per species, joined to the open marker by a line ----------
// Offsets (in screen pixels) for n dots on rings around the center. The first ring starts at
// minR (clear of the marker); extra rings are added for crowded locations (one has 81 species).
function ringOffsets(n, spacing, minR) {
  const out = [];
  let ring = 0;
  while (out.length < n) {
    const r = minR + ring * 44;
    const m = Math.min(n - out.length, Math.max(6, Math.floor((2 * Math.PI * r) / spacing)));
    const turn = ring % 2 ? Math.PI / m : 0; // turn every other ring a bit so the lines don't line up
    for (let j = 0; j < m; j++) {
      const a = -Math.PI / 2 + turn + (2 * Math.PI * j) / m;
      out.push({ dx: r * Math.cos(a), dy: r * Math.sin(a) });
    }
    ring++;
  }
  return out;
}

// hubSize: the diameter in pixels of the open marker, so the fan starts outside it
function buildSpokeTraces(species, size, hubSize) {
  if (!species.length) return [];
  const ordered = [...species].sort((a, b) => a.era - b.era || a.species.localeCompare(b.species));
  const n = ordered.length;
  const lat0 = ordered[0].lat, lon0 = ordered[0].long;

  // The map is Web Mercator: 512 * 2^zoom pixels around the world. This turns a pixel offset
  // into degrees at the current zoom, so the fan keeps the same size on screen at any zoom.
  const degPerPx = 360 / (512 * Math.pow(2, mapState.zoom));
  const latScale = Math.cos((lat0 * Math.PI) / 180);
  const crowded = n > 20;
  const nodeSize = d => Math.max(8, Math.min(size(d) * 0.8, crowded ? 14 : 22));
  const minR = Math.max(64, hubSize / 2 + 36);
  const points = ringOffsets(n, crowded ? 28 : 38, minR).map(o => ({
    lat: lat0 - o.dy * degPerPx * latScale,
    lon: lon0 + o.dx * degPerPx
  }));

  const lineLat = [], lineLon = [];
  points.forEach(p => { lineLat.push(lat0, p.lat, null); lineLon.push(lon0, p.lon, null); });

  const colorOf = mapState.colorBy === 'endemicity'
    ? d => ENDEM_COLORS[d.island_endemicity] || '#888'
    : d => ERAS[d.era].color;
  const nodeMarker = mapState.colorBy === 'flight'
    ? { color: ordered.map(d => d.flight_ability), colorscale: FLIGHT_SCALE, cmin: 0, cmax: 1, showscale: false }
    : { color: ordered.map(colorOf) };

  const base = { type: 'scattermap', showlegend: false };
  const traces = [
    { ...base, mode: 'lines', lat: lineLat, lon: lineLon, meta: 'spokes', hoverinfo: 'skip',
      line: { width: 1.5, color: '#555' }, opacity: 0.7 }
  ];

  const focusIndex = ordered.findIndex(d => d.species === mapState.focusSpecies);
  if (focusIndex >= 0) { // a dark halo under the clicked dot
    traces.push({ ...base, mode: 'markers', lat: [points[focusIndex].lat], lon: [points[focusIndex].lon],
      meta: 'halo', hoverinfo: 'skip', marker: { size: nodeSize(ordered[focusIndex]) + 10, color: '#111', opacity: 0.9 } });
  }
  traces.push({
    ...base, mode: 'markers', lat: points.map(p => p.lat), lon: points.map(p => p.lon), meta: 'node',
    customdata: ordered.map(d => d.species), text: ordered.map(d => `${speciesName(d)}<br>${CLICK_HINT}`), hoverinfo: 'text',
    marker: { ...nodeMarker, size: ordered.map(nodeSize), opacity: 1 }
  });
  return traces;
}

// ---------- island vs. continental summary above the map ----------
// Counts the species in the eras the slider is showing (not the legend, so it doesn't jump around).
function showEndemicitySummary(visible) {
  const box = document.getElementById('map-summary');
  if (!box) return;
  box.textContent = '';
  // only show it when the map is colored by island vs. continental
  box.style.display = mapState.colorBy === 'endemicity' ? '' : 'none';
  if (mapState.colorBy !== 'endemicity') return;
  if (!visible.length) {
    box.textContent = 'No species in the selected eras.';
    return;
  }
  const kinds = ['insular', 'continental'];
  const counts = Object.fromEntries(kinds.map(k => [k, visible.filter(d => d.island_endemicity === k).length]));

  // a thin two-color bar, then the numbers
  const bar = document.createElement('div');
  bar.style.cssText = 'display:flex;height:10px;margin:4px 0;border-radius:5px;overflow:hidden;background:#ddd;';
  const text = document.createElement('div');
  text.style.cssText = 'display:flex;flex-wrap:wrap;gap:4px 20px;font-size:.95rem;';
  kinds.forEach(k => {
    const pct = (100 * counts[k]) / visible.length;
    const seg = document.createElement('div');
    seg.style.cssText = `width:${pct}%;background:${ENDEM_COLORS[k]};`;
    bar.appendChild(seg);
    const label = document.createElement('span');
    const dot = document.createElement('span');
    dot.style.cssText = `display:inline-block;width:.7em;height:.7em;border-radius:50%;margin-right:6px;background:${ENDEM_COLORS[k]};`;
    const strong = document.createElement('strong');
    strong.textContent = `${pct.toFixed(1)}%`;
    label.append(dot, `${k[0].toUpperCase()}${k.slice(1)}: `, strong, ` (${counts[k]} of ${visible.length} species)`);
    text.appendChild(label);
  });
  box.append(text, bar);
}

// ---------- legend and click handling (attached once) ----------
function redrawMap() {
  drawMap(mapState.all, mapState.visible);
}

function attachMapHandlers(box) {
  if (box._avotrexHandlers) return;
  box._avotrexHandlers = true;

  // Plotly only reports clicks on data points, so a click on empty map comes from MapLibre itself.
  // If Plotly just reported a click on a marker or dot, that click is not "off the marker".
  const glMap = box._fullLayout && box._fullLayout.map && box._fullLayout.map._subplot && box._fullLayout.map._subplot.map;
  if (glMap) {
    glMap.on('click', () => {
      setTimeout(() => {
        if (Date.now() - (box._avotrexPointClickAt || 0) < 300) return;
        if (mapState.selectedKey) closeLocation();
      }, 50);
    });
  }

  box.on('plotly_click', event => {
    const point = event.points.find(p => p.customdata !== undefined);
    if (!point) return;
    box._avotrexPointClickAt = Date.now(); // tells the empty-map click handler below to stand down
    const role = point.data && point.data.meta;
    if (role === 'node') {
      mapState.focusSpecies = point.customdata; // highlight this species' card
      mapState.scrollToFocus = true;
      redrawMap();
    } else if (mapState.selectedKey === point.customdata) {
      closeLocation(); // clicking the open marker again closes it
    } else {
      mapState.selectedKey = point.customdata; // opening a marker closes the previous one
      mapState.focusSpecies = null;
      redrawMap();
    }
  });

  // Keep the fan the same size on screen when the user zooms
  box.on('plotly_relayout', event => {
    const zoom = event && event['map.zoom'];
    if (typeof zoom === 'number' && Math.abs(zoom - mapState.zoom) > 0.01) {
      mapState.zoom = zoom;
      if (mapState.selectedKey) redrawMap();
    }
  });

  // We keep the hidden set ourselves (one source of truth) and return false so Plotly's own
  // toggle doesn't also run; that way the slider and the panel always agree on what is hidden.
  box.on('plotly_legendclick', event => {
    const i = event.curveNumber;
    if (mapState.hidden.has(i)) mapState.hidden.delete(i);
    else mapState.hidden.add(i);
    redrawMap();
    return false;
  });

  box.on('plotly_legenddoubleclick', event => {
    const i = event.curveNumber;
    const others = mapState.cats.map((_, j) => j).filter(j => j !== i);
    const alreadyAlone = !mapState.hidden.has(i) && others.every(j => mapState.hidden.has(j));
    mapState.hidden.clear();
    if (!alreadyAlone) others.forEach(j => mapState.hidden.add(j)); // show only this item; again to show all
    redrawMap();
    return false;
  });
}

// ---------- drawing ----------
// all = every species (for stable sizing), visible = species up to the chosen era
function drawMap(all, visible) {
  const box = document.getElementById('map');
  if (!box) return;
  if (box.textContent === 'Loading map…') box.textContent = '';

  const size = makeSizer(all); // sized on all species so markers don't resize when the slider moves
  mapState.all = all;
  mapState.visible = visible;
  mapState.cats = buildCategories(all, mapState.colorBy);
  if (mapState.colorBy !== mapState.lastColorBy) { // new legend items: forget hidden items and the open location
    mapState.hidden.clear();
    mapState.selectedKey = null;
    mapState.focusSpecies = null;
    mapState.lastColorBy = mapState.colorBy;
  }

  // the open location's species; if none are left (slider or legend), the location closes
  const open = speciesAtSelected();
  if (mapState.selectedKey && !open.length) mapState.selectedKey = null;
  if (!open.some(d => d.species === mapState.focusSpecies)) mapState.focusSpecies = null;

  // Detect whether the timeline slider is at Present Day (the final era step)
  const eraSlider = document.querySelector('input[type="range"]');
  const isSliderAtMax = eraSlider
    ? Number(eraSlider.value) >= Number(eraSlider.max)
    : visible.length === all.length;

  // Use concentric rings ONLY in 'era' mode before Present Day; otherwise use pie charts
  const renderMode =
    mapState.colorBy === 'era' && !isSliderAtMax ? 'rings' : 'pie';

  // Group all non-hidden visible species by location
  const byLocation = new Map();
  visible.forEach(d => {
    const cIdx = mapState.cats.findIndex(c => c.match(d));
    if (cIdx === -1 || mapState.hidden.has(cIdx)) return;

    const key = locKey(d);
    if (!byLocation.has(key)) {
      byLocation.set(key, {
        key,
        lat: d.lat,
        long: d.long,
        allSpecies: [],
        byCat: new Map()
      });
    }
    const loc = byLocation.get(key);
    loc.allSpecies.push(d);
    if (!loc.byCat.has(cIdx)) loc.byCat.set(cIdx, []);
    loc.byCat.get(cIdx).push(d);
  });

  // marker diameter grows with the number of species at the location
  const calcSize = speciesList => {
    const extra = Math.min(speciesList.length - 1, 100);
    return Math.max(...speciesList.map(size)) + extra * 0.6;
  };

  const locationGroups = Array.from(byLocation.values()).map(loc => {
    const total = loc.allSpecies.length;
    // Build slices in chronological / legend order (Prehistoric = 0, Historical = 1, Edge of Extinction = 2)
    let cumulativeSpecies = [];
    let prevRadius = 0;
    const slices = Array.from(loc.byCat.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([cIdx, species]) => {
        const cat = mapState.cats[cIdx];
        const pct = Math.round((species.length / total) * 100);

        cumulativeSpecies = cumulativeSpecies.concat(species);
        // Cumulative radius grows as each new era adds species, with a minimum 4px ring step
        // so new outer rings are always visibly distinct around the inner circle
        const rawCumulativeRadius = calcSize(cumulativeSpecies) / 2;
        const cumulativeRadius =
          prevRadius === 0
            ? rawCumulativeRadius
            : Math.max(rawCumulativeRadius, prevRadius + 4);
        prevRadius = cumulativeRadius;

        return {
          eraIndex: cat.eraIndex ?? cIdx,
          label: cat.label,
          count: species.length,
          pct,
          radius: cumulativeRadius,
          color: cat.sliceColor(species),
          opacity: cat.sliceOpacity,
          note: cat.note ? cat.note(species) : ''
        };
      });

    // Overall marker diameter matches the outermost ring (or pie size)
    const markerSize =
      renderMode === 'rings' && slices.length
        ? slices[slices.length - 1].radius * 2
        : calcSize(loc.allSpecies);

    // hover shows only the name (or the species count for a shared location) and a bold hint
    let tooltip;
    if (loc.key === mapState.selectedKey) {
      tooltip = `${total} species at this location<br><b>Click to hide them</b>`;
    } else if (total === 1) {
      tooltip = `${speciesName(loc.allSpecies[0])}<br>${CLICK_HINT}`;
    } else {
      tooltip = `${total} species at this location<br>${CLICK_HINT}`;
    }

    return {
      ...loc,
      total,
      slices,
      size: markerSize,
      mode: renderMode,
      tooltip
    };
  });

  // 1. Dummy legend-only traces so Plotly renders the interactive legend & colorbar
  const legendTraces = mapState.cats.map((cat, i) => {
    const members = visible.filter(cat.match);
    const trace = {
      type: 'scattermap',
      mode: 'markers',
      name: `${cat.label} (${members.length})`,
      visible: mapState.hidden.has(i) ? 'legendonly' : true,
      lat: [null],
      lon: [null],
      marker: {
        color: cat.legendColor,
        size: 12
      }
    };

    if (mapState.colorBy === 'flight' && cat.showscale) {
      trace.marker.colorscale = FLIGHT_SCALE;
      trace.marker.cmin = 0;
      trace.marker.cmax = 1;
      trace.marker.showscale = true;
      // horizontal bar under the map; y is a fraction of the map height below its bottom edge,
      // so lower it if it touches the legend
      trace.marker.colorbar = {
        orientation: 'h', x: 0.5, xanchor: 'center', y: -0.07, yanchor: 'top',
        len: 0.5, thickness: 12,
        tickvals: [0, 0.5, 1], ticktext: ['0 (flightless)', '0.5', '1 (full flight)'],
        title: { text: 'Mean flight ability', side: 'bottom' }
      };
    }

    return trace;
  });

  // 2. Transparent interactive hit-target layer for hover tooltips and click selection.
  // The open location's target is a bit bigger so its dark ring can be clicked to close it.
  const hitTargetTrace = {
    type: 'scattermap',
    mode: 'markers',
    showlegend: false,
    lat: locationGroups.map(g => g.lat),
    lon: locationGroups.map(g => g.long),
    customdata: locationGroups.map(g => g.key),
    text: locationGroups.map(g => g.tooltip),
    hoverinfo: 'text',
    marker: {
      size: locationGroups.map(g => (g.key === mapState.selectedKey ? g.size + 12 : g.size)),
      color: 'rgba(0,0,0,0.01)'
    }
  };

  // 3. The fan-out for the open location goes after the legend items, so legend numbering is unchanged
  const openGroup = locationGroups.find(g => g.key === mapState.selectedKey);
  const fanTraces = buildSpokeTraces(openGroup ? open : [], size, openGroup ? openGroup.size : 0);

  const layout = {
    title: { text: 'Where the species lived' },
    margin: { t: 50, b: 10, l: 10, r: 10 }, // the top margin has to leave room for the title
    legend: { orientation: 'h', y: -0.02 },
    map: {
      style: MAP_STYLE, // swap style string here
      center: { lat: START_VIEW.lat, lon: START_VIEW.lon },
      zoom: START_VIEW.zoom,
      // a white veil between the basemap and the markers, to make the map less distracting
      layers: MAP_FADE > 0 ? [{
        below: 'traces', type: 'fill', sourcetype: 'geojson', color: '#ffffff', opacity: MAP_FADE,
        source: {
          type: 'Feature',
          geometry: {
            type: 'Polygon',
            coordinates: [[[-180, -85.05], [180, -85.05], [180, 85.05], [-180, 85.05], [-180, -85.05]]]
          }
        }
      }] : []
    },
    uirevision: 'map' // keep the user's zoom/pan when the slider, legend or dropdown redraws the map
  };

  Plotly.react('map', [...legendTraces, hitTargetTrace, ...fanTraces], layout, config).then(() => {
    attachMapHandlers(box);
    renderMapLibreMarkers(box, locationGroups);
  });
  showEndemicitySummary(visible);
  showDetails();
}

// ---------- wiring ----------
registerRenderer(drawMap, ['map']);

document.addEventListener('DOMContentLoaded', () => {
  // Escape closes the open location (unless the page menu is open; Escape closes that first)
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !mapState.selectedKey) return;
    if (document.documentElement.classList.contains('quick-links-open')) return;
    closeLocation();
  });

  const select = document.getElementById('map-color');
  if (!select) return;
  mapState.colorBy = select.value;
  select.addEventListener('change', () => {
    mapState.colorBy = select.value;
    if (state.all.length) drawMap(state.all, visibleData());
  });
});