// graphs/honeycreeper_link.js
// The Hawaii hand-off on the map page, in three parts. map.js is not edited; this file only watches it.
//   1. A pulsing ring on the Hawaii pie, so people can see there is more to explore there.
//   2. A card in the clicked-location panel (#map-details) with a button that opens the timeline.
//   3. A DRAWER under the map: a slim "peek" bar that is always visible, and the honeycreeper timeline in an iframe
//      that opens below it. Nothing is covered or replaced: the page scrolls down to the timeline and back.
// Loaded from index.markdown with one line:  <script src="{{ '/graphs/honeycreeper_link.js' | relative_url }}"></script>
(function () {
  'use strict';

  // Site root, taken from this script's own URL (.../graphs/honeycreeper_link.js), so the same file works
  // locally, under /Bird-Viz/ on GitHub Pages, or anywhere else.
  var BASE = new URL('../', document.currentScript.src).href;
  var PAGE_URL = BASE + 'honeycreeper_sankey.html';      // the Jekyll page (site header and navigation)
  var EMBED_URL = BASE + 'timeline/index.html?embed=1';  // the chart itself, shown in the drawer
  var BAR = 44;                                          // px: the always-visible peek bar
  var BLUE = '#2166ac';                                  // the "present day" blue the map and the timeline share

  var panel = document.getElementById('map-details');
  if (!panel) return;

  var reduced = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  var drawer = null;     // the section under the map
  var body = null;       // the part that opens and closes (holds the iframe)
  var toggle = null;     // the button on the peek bar
  var frame = null;
  var isOpen = false;
  var opener = null;
  var ringSeen = false;  // the ring has done its job once someone has opened the Hawaii location

  // ---------- 1. the pulsing ring ----------
  // The pies are drawn by MapLibre (a canvas), so there is nothing in the page to style. Instead a ring is placed
  // over the Hawaii pie with the map's own projection, and follows it when the map moves or redraws.
  var ring = null;
  var ringLabel = null;
  var hawaiiAt = null;

  function glMap() {
    var box = document.getElementById('map');
    return box && box._fullLayout && box._fullLayout.map && box._fullLayout.map._subplot && box._fullLayout.map._subplot.map;
  }

  function hawaiiLocation() {   // map.js groups species by "lat,long"; Hawaii is the group whose rows say Hawaiian_Islands
    if (hawaiiAt) return hawaiiAt;
    if (typeof mapState === 'undefined' || !mapState.all) return null;
    var row = mapState.all.find(function (d) { return d.archipelago === 'Hawaiian_Islands'; });
    if (row) hawaiiAt = { key: row.lat + ',' + row.long, lng: row.long, lat: row.lat };
    return hawaiiAt;
  }

  function markerDiameter(gl, key) {   // the pie's icon id ends in its size: "marker-pie-<n>-<species>-<diameter>"
    try {
      var hit = gl.queryRenderedFeatures({ layers: ['avotrex-pie-layer'] }).find(function (f) { return f.properties.key === key; });
      if (!hit) return 0;
      var m = /-(\d+)(-open)?$/.exec(hit.properties.icon);
      return m ? Number(m[1]) : 26;
    } catch (e) { return 0; }
  }

  function makeRing() {
    if (ring) return;
    var style = document.createElement('style');
    style.textContent =
      '.hc-ring{position:absolute;z-index:3;pointer-events:none;box-sizing:border-box;border-radius:50%;border:2px solid ' + BLUE + ';display:none}' +
      '.hc-ring::before,.hc-ring::after{content:"";position:absolute;inset:-2px;border-radius:50%;border:2px solid ' + BLUE + ';opacity:0;' +
        'animation:hc-pulse 2.4s ease-out infinite}' +
      '.hc-ring::after{animation-delay:1.2s}' +
      '@keyframes hc-pulse{0%{transform:scale(1);opacity:.8}100%{transform:scale(2.2);opacity:0}}' +
      '.hc-ring-label{position:absolute;z-index:3;pointer-events:none;display:none;white-space:nowrap;padding:2px 9px;font-size:.8rem;color:#111;' +
        'background:#fff;border:1px solid #ccc;border-radius:12px;box-shadow:0 1px 3px rgba(0,0,0,.12)}' +
      '@media (prefers-reduced-motion:reduce){.hc-ring::before,.hc-ring::after{animation:none;display:none}}';
    document.head.appendChild(style);
    var host = document.querySelector('.map-layout') || document.getElementById('map').parentNode;
    ring = document.createElement('div');
    ring.className = 'hc-ring';
    ring.setAttribute('aria-hidden', 'true');
    ringLabel = document.createElement('div');
    ringLabel.className = 'hc-ring-label';
    ringLabel.setAttribute('aria-hidden', 'true');
    ringLabel.textContent = 'Hawai\u02BBi honeycreepers: click to explore';
    host.append(ring, ringLabel);
  }

  function hideRing() {
    if (ring) { ring.style.display = 'none'; ringLabel.style.display = 'none'; }
  }

  function placeRing() {
    var gl = glMap();
    var loc = hawaiiLocation();
    var mapEl = document.getElementById('map');
    if (!gl || !loc || !mapEl || ringSeen || mapState.selectedKey) { hideRing(); return; }
    var d = markerDiameter(gl, loc.key);
    if (!d) { hideRing(); return; }   // the pie is not on screen (another era, or panned away)
    var p = gl.project([loc.lng, loc.lat]);   // in pixels from the top left of the MapLibre canvas, not of #map (Plotly adds margins)
    var size = d + 14;
    makeRing();
    var c = gl.getContainer().getBoundingClientRect();
    var h = ring.parentNode.getBoundingClientRect();
    var cx = c.left - h.left + p.x, cy = c.top - h.top + p.y;
    ring.style.display = 'block';
    ring.style.width = ring.style.height = size + 'px';
    ring.style.left = (cx - size / 2) + 'px';
    ring.style.top = (cy - size / 2) + 'px';
    ringLabel.style.display = 'block';
    ringLabel.style.left = (cx + size / 2 + 12) + 'px';
    ringLabel.style.top = (cy - ringLabel.offsetHeight / 2) + 'px';
  }

  function startRing() {   // the map and its data load after this script: look until they are there
    var tries = 0;
    var timer = window.setInterval(function () {
      var gl = glMap();
      if (++tries > 200) { window.clearInterval(timer); return; }
      if (!gl || !hawaiiLocation() || !gl.getLayer || !gl.getLayer('avotrex-pie-layer')) return;
      window.clearInterval(timer);
      gl.on('move', placeRing);
      gl.on('resize', placeRing);
      gl.on('idle', placeRing);   // fires after every redraw (era slider, legend, selecting a location)
      placeRing();
    }, 400);
  }

  // ---------- 2. the card in the clicked-location panel ----------
  // Each species card is a few <p> lines ("Passeriformes / Fringillidae", "Status: ...", "Hawaiian_Islands", ...).
  // Compare whole lines: textContent glues them together ("Hawaiian_IslandsFlight ability"), so a regex would miss.
  function lines(card) {
    return Array.prototype.map.call(card.querySelectorAll('p'), function (p) { return p.textContent.trim(); });
  }

  function addCallout() {
    if (panel.querySelector('.hc-callout')) return; // already there; also stops the observer re-triggering itself
    var cards = Array.prototype.filter.call(panel.querySelectorAll('.species-card'), function (card) {
      return lines(card).indexOf('Hawaiian_Islands') !== -1;
    });
    if (!cards.length) return;
    ringSeen = true;   // someone found the Hawaii location: the ring is no longer needed
    hideRing();
    var finches = cards.filter(function (card) {
      return lines(card).some(function (t) { return /\/ Fringillidae$/.test(t); });
    }).length;

    var card = document.createElement('div');
    card.className = 'species-card hc-callout';
    card.style.border = '2px solid ' + BLUE;
    card.style.marginBottom = '8px';

    var title = document.createElement('strong');
    title.textContent = 'Hawai\u02BBi honeycreepers';
    var text = document.createElement('p');
    text.textContent = (finches ? finches + ' extinct honeycreepers are listed here. ' : '') +
      'The timeline adds the survivors: one founding finch branching into 60+ lineages, and how most were lost.';

    var open = document.createElement('button');
    open.type = 'button';
    open.textContent = 'Open the timeline \u2193';
    open.style.cssText = 'margin:0 8px 4px 0;padding:2px 8px;font:inherit;font-size:.85rem;cursor:pointer;';
    open.addEventListener('click', function () { openDrawer(open); });

    var page = document.createElement('a');
    page.href = PAGE_URL;
    page.textContent = 'Open as a page';
    page.style.cssText = 'display:inline-block;white-space:nowrap;font-size:.85rem;';

    card.append(title, text, open, page);
    var list = panel.querySelector('.species-list');
    if (list) panel.insertBefore(card, list);
    else panel.appendChild(card);
    prepareFrame();   // the chart starts loading now, so it is ready by the time the button is pressed
  }

  // ---------- 3. the drawer ----------
  function buildDrawer() {
    if (drawer) return;
    drawer = document.createElement('section');
    drawer.id = 'hc-drawer';
    drawer.setAttribute('aria-label', 'Hawaiian honeycreepers: timeline of loss');
    drawer.tabIndex = -1;
    drawer.style.cssText = 'position:relative;width:100%;margin-top:24px;background:#fdfdfd;outline:0;border-top:1px solid #e8e8e8;border-bottom:1px solid #e8e8e8;';

    // the peek bar: always on the page, so the timeline can be found without hunting for the Hawaii marker
    var bar = document.createElement('div');
    bar.style.cssText = 'display:flex;align-items:center;gap:16px;height:' + BAR + 'px;padding:0 16px;box-sizing:border-box;' +
      'background:#f4f7fb;font-size:.95rem;cursor:pointer;';
    var heading = document.createElement('strong');
    heading.textContent = 'Hawai\u02BBi honeycreepers: a timeline of loss';
    var hint = document.createElement('span');
    hint.textContent = 'one founding finch, 61 lineages, and how most were lost';
    hint.style.cssText = 'flex:1;color:#5f6368;font-size:.85rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
    var full = document.createElement('a');
    full.href = PAGE_URL;
    full.textContent = 'Open as a page';
    full.style.cssText = 'white-space:nowrap;font-size:.85rem;';
    full.addEventListener('click', function (event) { event.stopPropagation(); });
    toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.textContent = 'Open the timeline \u2193';
    toggle.style.cssText = 'font:inherit;font-size:.85rem;cursor:pointer;padding:2px 10px;white-space:nowrap;';
    toggle.addEventListener('click', function (event) { event.stopPropagation(); if (isOpen) closeDrawer(); else openDrawer(toggle); });
    bar.addEventListener('click', function () { if (!isOpen) openDrawer(toggle); });
    bar.append(heading, hint, full, toggle);

    // The part that opens. The iframe always has its final size (a hidden frame has no size, and the chart lays itself
    // out for the size it loads at), so the body is only clipped to nothing while closed.
    body = document.createElement('div');
    body.style.cssText = 'height:0;overflow:hidden;opacity:0;transition:opacity .6s ease;';
    frame = document.createElement('iframe');
    frame.title = 'Hawaiian honeycreeper timeline';
    frame.style.cssText = 'display:block;width:100%;height:calc(100vh - ' + (BAR + 2) + 'px);border:0;';
    frame.addEventListener('load', function () { if (isOpen) tellFrame(); });
    body.append(frame);

    drawer.append(bar, body);
    var anchor = document.getElementById('era-controls') || document.querySelector('.map-layout') || panel;
    anchor.insertAdjacentElement('afterend', drawer);
    fit();
    window.addEventListener('resize', fit);
    if (window.ResizeObserver) new ResizeObserver(fit).observe(document.documentElement);   // also when a scrollbar appears or goes

    // The page-menu button (the hamburger from quick-links.html) is fixed to the window, so it would sit on top of the
    // chart's sidebar. Hide it while the open drawer fills the window; the map page shows it again as soon as you leave.
    var style = document.createElement('style');
    style.textContent = '.hc-drawer-in-view #quick-links-toggle { display: none; }';
    document.head.appendChild(style);
    new IntersectionObserver(function (entries) {
      document.documentElement.classList.toggle('hc-drawer-in-view', isOpen && entries[0].intersectionRatio > 0.6);
    }, { threshold: [0, 0.6, 1] }).observe(drawer);
  }

  function fit() {   // the whole window wide, whatever the width of the text column it sits in
    if (!drawer) return;
    drawer.style.marginLeft = '0';
    drawer.style.width = document.documentElement.clientWidth + 'px';
    drawer.style.marginLeft = -drawer.getBoundingClientRect().left + 'px';
  }

  function prepareFrame() {   // load the chart (once), without opening anything
    buildDrawer();
    if (!frame.getAttribute('src')) frame.src = EMBED_URL;
  }

  function tellFrame() {   // the timeline starts its time-lapse when it hears this (once)
    try { frame.contentWindow.postMessage({ type: 'hc-open' }, '*'); } catch (e) { /* frame not ready: the load event retries */ }
  }

  function openDrawer(from) {
    prepareFrame();
    opener = from;
    isOpen = true;
    toggle.textContent = '\u2191 Back to the map';
    // The body takes its full height at once, so the page is tall enough for the scroll below to reach the top of
    // the bar; the chart then fades in while the page scrolls down to it.
    body.style.height = 'calc(100vh - ' + (BAR + 2) + 'px)';   // the bar plus the section's two 1 px borders: one window tall in all
    fit();
    drawer.getBoundingClientRect();                         // flush, so the fade below animates
    body.style.opacity = '1';
    drawer.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
    window.setTimeout(function () {                         // once the scroll has arrived
      if (!isOpen) return;
      tellFrame();
      drawer.focus({ preventScroll: true });
    }, reduced ? 0 : 750);
  }

  function closeDrawer() {
    if (!drawer || !isOpen) return;
    isOpen = false;
    toggle.textContent = 'Open the timeline \u2193';
    body.style.opacity = '0';
    (document.querySelector('.map-layout') || panel).scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' });
    // collapse once the page has scrolled away (collapsing earlier would shorten the page under the scroll)
    window.setTimeout(function () { if (!isOpen) body.style.height = '0'; }, reduced ? 0 : 800);
    // map.js rebuilds the panel on redraws, so the button that opened the drawer may be gone: use the current one
    var back = opener && opener.isConnected && opener !== toggle ? opener : panel.querySelector('.hc-callout button');
    if (back) back.focus({ preventScroll: true });
  }

  function drawerInView() {   // Escape only closes the drawer while you are looking at it
    if (!drawer || !isOpen) return false;
    var r = drawer.getBoundingClientRect();
    return r.top < window.innerHeight * 0.5 && r.bottom > window.innerHeight * 0.5;
  }

  // Escape closes the drawer first. map.js also closes the open location on Escape (a document listener), so this
  // listener runs in the capture phase on window and stops the event while the drawer is in view: one key, one layer.
  window.addEventListener('keydown', function (event) {
    if (event.key !== 'Escape' || !drawerInView()) return;
    event.stopPropagation();
    closeDrawer();
  }, true);
  // Escape pressed while the keyboard focus is inside the chart: the chart forwards it as a message
  window.addEventListener('message', function (event) {
    if (event.data && event.data.type === 'hc-close' && frame && event.source === frame.contentWindow && drawerInView()) closeDrawer();
  });

  buildDrawer();
  new MutationObserver(addCallout).observe(panel, { childList: true });
  addCallout();
  startRing();
  // Load the chart when the page is quiet, so opening the drawer never shows an empty panel.
  window.addEventListener('load', function () { window.setTimeout(prepareFrame, 4000); });
})();
