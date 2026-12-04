// map.js: the one Avotrex map. Load AFTER common.js (it loads the CSV, builds the era
// slider, and calls drawMap below with all species and the species up to the chosen era).

const mapState = {
  colorBy: 'era',
  all: [],
  visible: [],
  cats: [],            // the legend items for the current colorBy
  hidden: new Set(),   // indexes into cats that the user hid via the legend
  selectedKey: null,   // the clicked location, "lat,long"
  lastColorBy: null
};

const locKey = d => `${d.lat},${d.long}`;
const mean = list => list.reduce((a, b) => a + b, 0) / list.length;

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
function createMarkerImageData(slices, radius, mode) {
  const dpr = window.devicePixelRatio || 1;
  const pad = 2;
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
      const roundedSize = Math.round(loc.size);
      const iconId = `marker-${loc.mode}-${idx}-${loc.total}-${roundedSize}`;
      const radius = roundedSize / 2;
      const { data, pixelRatio } = createMarkerImageData(loc.slices, radius, loc.mode);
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
          icon: iconId
        }
      };
    });

    glMap.addSource(SOURCE_ID, {
      type: 'geojson',
      data: { type: 'FeatureCollection', features }
    });

    glMap.addLayer({
      id: LAYER_ID,
      type: 'symbol',
      source: SOURCE_ID,
      layout: {
        'icon-image': ['get', 'icon'],
        'icon-allow-overlap': true,
        'icon-ignore-placement': true
      }
    });
  };

  if (glMap.isStyleLoaded()) {
    applyLayer();
  } else {
    glMap.once('styledata', applyLayer);
  }
}

// ---------- the clicked-location panel ----------
function showDetails() {
  const details = document.getElementById('map-details');
  if (!details) return;
  const { selectedKey, visible, cats, hidden } = mapState;
  const catIndex = d => cats.findIndex(c => c.match(d));
  const species = selectedKey
    ? visible.filter(d => locKey(d) === selectedKey && !hidden.has(catIndex(d)))
    : [];

  details.textContent = '';
  if (!species.length) {
    details.textContent = 'Click a marker to see the species at this location.';
    return;
  }

  const heading = document.createElement('h2');
  heading.textContent = `${species.length} species`;
  const list = document.createElement('ul');
  list.className = 'species-list';
  species.forEach(d => {
    const item = document.createElement('li');
    item.className = 'species-card';
    item.style.border = `2px solid ${ERAS[d.era].color}`;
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
    list.appendChild(item);
  });
  details.append(heading, list);
}

// ---------- legend and click handling (attached once) ----------
function redrawMap() {
  drawMap(mapState.all, mapState.visible);
}

function attachMapHandlers(box) {
  if (box._avotrexHandlers) return;
  box._avotrexHandlers = true;

  box.on('plotly_click', event => {
    const point = event.points.find(p => p.customdata !== undefined);
    if (!point) return;
    mapState.selectedKey = point.customdata;
    showDetails();
  });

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
    if (!alreadyAlone) others.forEach(j => mapState.hidden.add(j));
    redrawMap();
    return false;
  });
}

// ---------- drawing ----------
function drawMap(all, visible) {
  const box = document.getElementById('map');
  if (!box) return;
  if (box.textContent === 'Loading map…') box.textContent = '';

  const size = makeSizer(all);
  mapState.all = all;
  mapState.visible = visible;
  mapState.cats = buildCategories(all, mapState.colorBy);
  if (mapState.colorBy !== mapState.lastColorBy) {
    mapState.hidden.clear();
    mapState.selectedKey = null;
    mapState.lastColorBy = mapState.colorBy;
  }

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

    let tooltip;
    if (total === 1) {
      tooltip = hoverText(loc.allSpecies[0]);
    } else {
      const breakdown = slices
        .map(s => `${s.label}: ${s.pct}% (${s.count})${s.note ? ` — ${s.note}` : ''}`)
        .join('<br>');
      tooltip = `<b>${total} species at this location</b><br>${breakdown}<br><i>Click to see them</i>`;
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
      trace.marker.colorbar = {
        orientation: 'h', x: 0.5, xanchor: 'center', y: -0.07, yanchor: 'top',
        len: 0.5, thickness: 12,
        tickvals: [0, 0.5, 1], ticktext: ['0 (flightless)', '0.5', '1 (full flight)'],
        title: { text: 'Mean flight ability', side: 'bottom' }
      };
    }

    return trace;
  });

  // 2. Transparent interactive hit-target layer for hover tooltips and click selection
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
      size: locationGroups.map(g => g.size),
      color: 'rgba(0,0,0,0.01)'
    }
  };

  const layout = {
    title: { text: 'Where the species lived' },
    margin: { t: 50, b: 10, l: 10, r: 10 },
    legend: { orientation: 'h', y: -0.02 },
    map: {
      style: 'open-street-map',
      center: { lat: 20.6, lon: -157.5 },
      zoom: 1.1
    },
    uirevision: 'map'
  };

  Plotly.react('map', [...legendTraces, hitTargetTrace], layout, config).then(() => {
    attachMapHandlers(box);
    renderMapLibreMarkers(box, locationGroups);
  });
  showDetails();
}

// ---------- wiring ----------
registerRenderer(drawMap, ['map']);

document.addEventListener('DOMContentLoaded', () => {
  const select = document.getElementById('map-color');
  if (!select) return;
  mapState.colorBy = select.value;
  select.addEventListener('change', () => {
    mapState.colorBy = select.value;
    if (state.all.length) drawMap(state.all, visibleData());
  });
});