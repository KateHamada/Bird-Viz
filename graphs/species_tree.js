// common.js: common code for all pages. Load before map.js and species_common.js.
// species_common.js: common code for species pages. Load after common.js, before species_tree.js.
// species-tree.js: the taxonomic tree for one species. Load after species-common.js.
// Page element: <div id="species-tree">

const SPT_CSS = `
.sp-tree, .sp-tree ul { list-style: none; margin: 0; padding-left: 18px; border-left: 1px solid rgba(128,128,128,.4); }
.sp-tree { padding-left: 0; border-left: 0; }
.sp-tree li { margin: 3px 0; line-height: 1.45; }
.sp-tree summary { cursor: pointer; }
.sp-tree [aria-current] { font-weight: 700; }
.sp-rank { font-size: .68rem; text-transform: uppercase; letter-spacing: .05em; opacity: .65; margin-right: 6px; }
.sp-count { opacity: .65; font-size: .82rem; margin-left: 6px; }
.sp-legend { display: flex; flex-wrap: wrap; gap: 4px 16px; font-size: .8rem; margin-top: 10px; opacity: .85; }
`;

// ---------- taxonomic tree ----------
function speciesItem(row, selected) {
  const li = mk('li');
  const tr = sp.traits.get(row.species);
  const dot = mk('span', 'sp-dot');
  dot.style.background = tr ? ERAS[tr.era].color : '#999';
  dot.setAttribute('aria-hidden', 'true');
  li.appendChild(dot);

  const name = prettyName(row.species);
  if (selected) {
    const s = mk('strong', null, name);
    s.setAttribute('aria-current', 'true');
    li.appendChild(s);
  } else {
    const a = mk('a', null, name);
    a.href = '?species=' + encodeURIComponent(row.species);
    a.addEventListener('click', ev => {
      if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.button !== 0) return; // let new-tab clicks through
      ev.preventDefault();
      show(row.species, true);
    });
    li.appendChild(a);
  }
  li.appendChild(mk('span', 'sp-code', tr ? tr.status : row.status));
  if (row.common_name) li.appendChild(mk('span', 'sp-common', row.common_name));
  return li;
}

function groupRows(rows, key) {
  const groups = new Map();
  rows.forEach(row => {
    if (!groups.has(row[key])) groups.set(row[key], []);
    groups.get(row[key]).push(row);
  });
  return groups;
}

function taxonNode(rank, name, countText, rows, selected, buildChildren) {
  const li = mk('li');
  const details = mk('details');
  details.open = rows.some(row => row.species === selected);
  const summary = mk('summary');
  summary.append(mk('span', 'sp-rank', rank), mk('strong', null, name), mk('span', 'sp-count', countText));
  const children = mk('ul');
  buildChildren(children);
  details.append(summary, children);
  li.appendChild(details);
  return li;
}

function renderTree(key) {
  const box = byId('species-tree');
  if (!box) return;
  injectStyle('spt-style', SPT_CSS);
  box.textContent = '';

  const root = mk('ul', 'sp-tree');
  [...groupRows(sp.tax, 'superorder').entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .forEach(([superorder, superRows]) => {
      const orders = groupRows(superRows, 'order');
      root.appendChild(taxonNode(
        'superorder', superorder, `${superRows.length} species, ${orders.size} orders`,
        superRows, key, superChildren => {
          [...orders.entries()].sort(([a], [b]) => a.localeCompare(b)).forEach(([order, orderRows]) => {
            const families = groupRows(orderRows, 'family');
            superChildren.appendChild(taxonNode(
              'order', order, `${orderRows.length} species, ${families.size} families`,
              orderRows, key, orderChildren => {
                [...families.entries()].sort(([a], [b]) => a.localeCompare(b)).forEach(([family, familyRows]) => {
                  const genera = groupRows(familyRows, 'genus');
                  orderChildren.appendChild(taxonNode(
                    'family', family, `${familyRows.length} species, ${genera.size} genera`,
                    familyRows, key, familyChildren => {
                      [...genera.entries()].sort(([a], [b]) => a.localeCompare(b)).forEach(([genus, genusRows]) => {
                        familyChildren.appendChild(taxonNode(
                          'genus', genus, `${genusRows.length} species`,
                          genusRows, key, genusChildren => {
                            genusRows.forEach(row =>
                              genusChildren.appendChild(speciesItem(row, row.species === key)));
                          }));
                      });
                    }));
                });
              }));
          });
        }));
    });

  const h = mk('h3', null, 'Taxonomic tree');
  const note = mk('p', 'sp-note',
    'Taxonomic hierarchy from the taxonomy file, not an evolutionary tree. Branches outside the selected species are collapsed; click to explore.');

  const legend = mk('div', 'sp-legend');
  ERAS.forEach((era, i) => {
    if (!sp.all.some(d => d.era === i)) return; // skip eras with no species (Present Day)
    const item = mk('span');
    const dot = mk('span', 'sp-dot');
    dot.style.background = era.color;
    dot.setAttribute('aria-hidden', 'true');
    item.append(dot, `${era.label} (${era.statuses.join(', ')})`);
    legend.appendChild(item);
  });

  box.append(h, note, root, legend);
}

registerSpeciesRenderer(renderTree);