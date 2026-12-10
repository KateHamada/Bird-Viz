// palettes.js - every color on the page lives here.
// Switch with ?pal=site | kate | poc | night, or edit a value and refresh.
// The four era colors are Kate's map colors (graphs/common.js, ERAS), so the map legend and the timeline agree;
// everything else (ancestry, bands, drivers, paper, ink) is this project's own choice.
window.HC_PALETTES = {
  site: {   // the default: the map page's look (minima: #fdfdfd page, #111 text, #e8e8e8 rules, white cards with a #ccc border, native-looking controls)
    label: 'Match the map',
    era: { prehistoric: '#8c6d31', historic: '#7b3294', edge: '#d6604d', present: '#2166ac' },
    stem: { fill: '#7f90a8', edge: '#7f90a8', trunk: '#7f90a8' },
    band: { polynesian: ['#efe3c6', 0.6], culex: ['#dbe4f0', 0.7], malaria: ['#f7d9d2', 0.7] },
    milestone: { polynesian: '#8c6d31', cook: '#7b3294', culex: '#4d6b8f', malaria: '#c4452f', usfws: '#a32016' },
    driver: { malaria: '#d6604d', predators: '#5b6b80', habitat: '#4d7c3a', historical: '#8c6d31', unknown: '#b4bcc8' },
    ring: '#a32016', surveyFill: '#ffffff', surveyStroke: '#1b3a63', tick: '#9aa0a8', line: '#e8e8e8', legendBg: '#ffffff',
    ribbonOpacity: 0.95,
    css: { bg: '#fdfdfd', chart: '#f4f4f5', ink: '#111111', muted: '#5f6368', rule: '#e8e8e8', panel: '#ffffff', halo: '#fdfdfd',
           grid: '#e3e3e6', 'label-extinct': '#40454d', 'clade-ink': '#2f3d50', accent: '#2a7ae2',
           'card-edge': '#cccccc', 'btn-edge': '#767676', 'btn-bg': '#efefef', 'btn-r': '4px',
           'step-on-bg': '#e8f0fc', 'step-on-ink': '#111111', 'step-on-shadow': 'inset 3px 0 0 #2a7ae2', 'step-on-weight': '600',
           'tip-bg': '#ffffff', 'tip-ink': '#111111', 'tip-sci': '#555555', 'tip-k': '#6b7280', 'tip-edge': '#cccccc',
           'tab-deep': '#e7ecf3', 'tab-human': '#f0e9d6', 'tab-edge': '#d3d8df' }
  },
  poc: {
    label: 'Proof of concept',
    era: { prehistoric: '#8c6d31', historic: '#7b3294', edge: '#d6604d', present: '#2166ac' },
    stem: { fill: '#9d94bd', edge: '#6f6696', trunk: '#8a83ad' },
    band: { polynesian: ['#f1e7d2', 0.55], culex: ['#e6e0ee', 0.5], malaria: ['#f6d9d3', 0.55] },
    milestone: { polynesian: '#8c6d31', cook: '#7b3294', culex: '#64748b', malaria: '#d6604d', usfws: '#b91c1c' },
    driver: { malaria: '#d6604d', predators: '#6b7280', habitat: '#4d7c3a', historical: '#8b6f47', unknown: '#b8bfca' },
    ring: '#b91c1c', surveyFill: '#ffffff', surveyStroke: '#0d3a6b', tick: '#94a3b8', line: '#d9deea', legendBg: '#ffffff',
    ribbonOpacity: 0.9,
    css: { bg: '#ffffff', chart: '#f6f7fb', ink: '#1f2937', muted: '#6b7280', rule: '#e5e7eb', panel: '#f8fafc', halo: '#ffffff',
           grid: '#e4e7f0', 'label-extinct': '#475569', 'clade-ink': '#4f4577', accent: '#2166ac' }
  },
  kate: {
    label: 'Warm paper (earlier look)',
    era: { prehistoric: '#8c6d31', historic: '#7b3294', edge: '#d6604d', present: '#2166ac' },
    stem: { fill: '#7f90a8', edge: '#7f90a8', trunk: '#7f90a8' },   // mid slate, about 3:1 against the panel; it shares no hue with the four eras
    band: { polynesian: ['#efe3c8', 0.6], culex: ['#dde5ef', 0.7], malaria: ['#f8dcd4', 0.65] },
    milestone: { polynesian: '#8c6d31', cook: '#7b3294', culex: '#5b6b80', malaria: '#d6604d', usfws: '#a32016' },
    driver: { malaria: '#d6604d', predators: '#5b6b80', habitat: '#4d7c3a', historical: '#8c6d31', unknown: '#b4bcc8' },
    ring: '#a32016', surveyFill: '#ffffff', surveyStroke: '#1b3a63', tick: '#9aa7b8', line: '#dcd8cc', legendBg: '#fffdf8',
    ribbonOpacity: 0.95,
    css: { bg: '#fbfaf6', chart: '#f3f0e8', ink: '#1b2430', muted: '#667386', rule: '#e2ded3', panel: '#f1eee6', halo: '#fbfaf6',
           grid: '#e1ddd0', 'label-extinct': '#4b5868', 'clade-ink': '#3d4a5e', accent: '#2166ac' }
  },
  night: {
    label: 'Night (deep time)',
    era: { prehistoric: '#d9b05a', historic: '#b985dc', edge: '#ff7f6b', present: '#58a8f7' },
    stem: { fill: '#566b8c', edge: '#566b8c', trunk: '#566b8c' },
    band: { polynesian: ['#3b3424', 0.55], culex: ['#2a3a55', 0.55], malaria: ['#4a2b30', 0.55] },
    milestone: { polynesian: '#d9b05a', cook: '#b985dc', culex: '#8ea3bf', malaria: '#ff7f6b', usfws: '#ff6b6b' },
    driver: { malaria: '#ff7f6b', predators: '#8ea3bf', habitat: '#6fbf73', historical: '#d9b05a', unknown: '#62728a' },
    ring: '#ff6b6b', surveyFill: '#0d1726', surveyStroke: '#e8eef6', tick: '#6b7d96', line: '#27384f', legendBg: '#13233b',
    ribbonOpacity: 0.92,
    css: { bg: '#0b1422', chart: '#0f1c2f', ink: '#e8eef6', muted: '#98abc2', rule: '#233349', panel: '#13233b', halo: '#0f1c2f',
           grid: '#1b2b42', 'label-extinct': '#b4c3d6', 'clade-ink': '#c6d4e6', accent: '#58a8f7' }
  }
};
