// preview_site.js - a stand-in for `bundle exec jekyll serve` on a machine without Ruby.
//   node honeycreeper/tools/preview_site.js          then open  http://localhost:4000/Bird-Viz/
//   node honeycreeper/tools/preview_site.js 8080     another port
//
// It serves this repository under the same baseurl as GitHub Pages (/Bird-Viz) and imitates the parts of Jekyll
// that this site needs:
//   1. a page file (index.markdown, citation.markdown, ...) loses its front matter;
//   2. {{ '/x' | relative_url }} becomes /Bird-Viz/x, and {% include f.html %} pastes in _includes/f.html;
//   3. the markdown becomes HTML: paragraphs, # headings, - and 1. lists, [links](url), *emphasis*, `code`, > quotes
//      and ``` fences. Raw HTML blocks (<div>, <style>, <script>, ...) are copied through untouched, as kramdown does.
//      Not handled: nested lists, tables, {: .class} attribute lists, markdown="1" blocks and curly quotes;
//   4. the page goes into a shell that imitates minima's header bar, footer, 1400 px column (assets/main.scss) and type.
// The shell is an imitation, not the theme: before merging, also look at the GitHub Pages deploy (or run Jekyll).
// Every file is read from disk on each request, so just refresh after an edit.
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const PORT = Number(process.argv[2]) || 4000;
const config = fs.readFileSync(path.join(ROOT, '_config.yml'), 'utf8');
const BASE = ((config.match(/^baseurl:\s*"?([^"\s#]*)"?/m) || [])[1]) || '';   // "/Bird-Viz"
const SITE_TITLE = ((config.match(/^title:\s*(.+?)\s*$/m) || [])[1]) || 'Site';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.csv': 'text/csv; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg' };

function liquid(text) {
  return text
    .replace(/\{%\s*include\s+([^\s%]+)\s*%\}/g, function (all, name) {
      const file = path.join(ROOT, '_includes', name);
      return fs.existsSync(file) ? liquid(fs.readFileSync(file, 'utf8')) : '';
    })
    .replace(/\{%\s*if[^%]*%\}.*?\{%\s*endif\s*%\}/g, '')   // e.g. the aria-current marker in the navigation
    .replace(/\{\{\s*(['"])([^'"]*)\1\s*\|\s*relative_url\s*\}\}/g, function (all, q, p) { return BASE + p; })
    .replace(/\{\{\s*site\.baseurl\s*\}\}/g, BASE);
}

function pageSource(rel) {   // "honeycreeper_sankey.html" -> the .markdown / .md / .html file Jekyll would build it from
  const stem = rel.replace(/\.html$/, '');
  return ['.markdown', '.md', '.html'].map(function (ext) { return path.join(ROOT, stem + ext); })
    .find(function (file) { return fs.existsSync(file) && /^---\r?\n/.test(fs.readFileSync(file, 'utf8')); });
}

// ---------- markdown (a small subset of what kramdown does) ----------
const BLOCK_TAGS = /^(address|article|aside|blockquote|body|canvas|datalist|dd|details|div|dl|dt|fieldset|figcaption|figure|footer|form|h[1-6]|header|hr|iframe|legend|main|menu|nav|ol|optgroup|p|pre|script|section|style|summary|svg|table|tbody|td|template|tfoot|th|thead|tr|ul)$/i;
const HEADING = /^ {0,3}(#{1,6})[ \t]+(.*?)[ \t]*#*[ \t]*$/;
const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const ITEM = /^ {0,3}([-*+]|\d+\.)[ \t]+(.*)$/;
const FENCE = /^ {0,3}(```|~~~)/;
const ATTRS = /^\s*\{:[^}]*\}\s*$/;   // kramdown's {: .class} lines are skipped, not applied

function esc(s) { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

function htmlTag(line) {   // the block-level HTML tag a line opens (or closes), or null; <u>, <a>, <button>... are inline
  const m = line.match(/^ {0,3}<(\/?)([A-Za-z][\w-]*)(?=[\s>/]|$)/);
  return m && BLOCK_TAGS.test(m[2]) ? { name: m[2].toLowerCase(), closing: !!m[1] } : null;
}

function startsBlock(line) {
  return HEADING.test(line) || RULE.test(line) || ITEM.test(line) || FENCE.test(line) || /^ {0,3}>/.test(line) || /^ {0,3}<!--/.test(line) || !!htmlTag(line);
}

function htmlBlockEnd(lines, start, tag) {   // the line after the </tag> that closes the block (blank lines inside are fine)
  if (tag === 'hr') return start + 1;
  const open = new RegExp('<' + tag + '(?=[\\s>/]|$)', 'gi'), close = new RegExp('</' + tag + '\\s*>', 'gi');   // "<iframe" may end its line, with the attributes on the next lines
  let depth = 0;
  for (let j = start; j < lines.length; j++) {
    depth += (lines[j].match(open) || []).length - (lines[j].match(close) || []).length;
    if (depth <= 0) return j + 1;
  }
  return lines.length;
}

function inline(text) {
  const kept = [];
  const keep = function (html) { kept.push(html); return '\u0000' + (kept.length - 1) + '\u0000'; };   // hides a finished piece from the later rules
  text = text
    .replace(/(`+)([\s\S]*?[^`])\1(?!`)/g, function (all, ticks, code) { return keep('<code>' + esc(code.trim()) + '</code>'); })
    .replace(/\\([\\`*_{}[\]()#+\-.!<>|])/g, function (all, ch) { return keep(esc(ch)); })
    .replace(/<(https?:\/\/[^>\s]+)>/g, function (all, url) { return keep('<a href="' + url + '">' + esc(url) + '</a>'); })
    .replace(/<\/?[A-Za-z][^>]*>|<!--[\s\S]*?-->/g, function (tag) { return keep(tag); })   // inline HTML such as <u> or <br>
    .replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)/g, function (all, alt, src, title) {
      return keep('<img src="' + src + '" alt="' + alt + '"' + (title ? ' title="' + title + '"' : '') + '>');
    })
    .replace(/\[((?:[^[\]]|\[[^\]]*\])*)\]\(((?:[^()\s]|\([^)]*\))+)(?:\s+"([^"]*)")?\)/g, function (all, label, url, title) {
      return keep('<a href="' + url + '"' + (title ? ' title="' + title + '"' : '') + '>') + label + keep('</a>');
    })
    .replace(/\*\*([^*\n]+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^\w*])\*([^*\n]+?)\*(?![\w*])/g, '$1<em>$2</em>')
    .replace(/(^|\W)_([^_\n]+?)_(?!\w)/g, '$1<em>$2</em>')
    .replace(/ {2,}\n/g, '<br>\n');
  return text.replace(/\u0000(\d+)\u0000/g, function (all, k) { return kept[Number(k)]; });
}

function list(lines, i) {   // one flat list; blank lines between items make it "loose" (each item wrapped in <p>)
  const ordered = /^ {0,3}\d/.test(lines[i]), items = [];
  let loose = false;
  while (i < lines.length) {
    const m = lines[i].match(ITEM);
    if (m) items.push([m[2]]);
    else if (!lines[i].trim()) {
      let j = i;
      while (j < lines.length && !lines[j].trim()) j++;
      if (j >= lines.length || !(ITEM.test(lines[j]) || /^ {2,}\S/.test(lines[j]))) break;
      loose = true; i = j; continue;
    } else if (/^ {2,}\S/.test(lines[i]) || !startsBlock(lines[i])) items[items.length - 1].push(lines[i].trim());
    else break;
    i++;
  }
  const tag = ordered ? 'ol' : 'ul';
  return { next: i, html: '<' + tag + '>' + items.map(function (item) {
    const text = inline(item.join('\n'));
    return '<li>' + (loose ? '<p>' + text + '</p>' : text) + '</li>';
  }).join('') + '</' + tag + '>' };
}

function markdown(src) {
  const lines = src.replace(/\r\n/g, '\n').split('\n'), out = [];
  let i = 0, m;
  while (i < lines.length) {
    const line = lines[i], tag = htmlTag(line);
    if (!line.trim() || ATTRS.test(line)) { i++; }
    else if (/^ {0,3}<!--/.test(line)) {
      let j = i;
      while (j < lines.length && lines[j].indexOf('-->') < 0) j++;
      out.push(lines.slice(i, j + 1).join('\n')); i = j + 1;
    } else if (tag) {
      const end = tag.closing ? i + 1 : htmlBlockEnd(lines, i, tag.name);
      out.push(lines.slice(i, end).join('\n')); i = end;
    } else if ((m = line.match(HEADING))) {
      out.push('<h' + m[1].length + '>' + inline(m[2]) + '</h' + m[1].length + '>'); i++;
    } else if (RULE.test(line)) {
      out.push('<hr>'); i++;
    } else if ((m = line.match(FENCE))) {
      let j = i + 1;
      while (j < lines.length && lines[j].trim().indexOf(m[1]) !== 0) j++;
      out.push('<pre><code>' + esc(lines.slice(i + 1, j).join('\n')) + '</code></pre>'); i = j + 1;
    } else if (/^ {0,3}>/.test(line)) {
      const quoted = [];
      while (i < lines.length && /^ {0,3}>/.test(lines[i])) quoted.push(lines[i++].replace(/^ {0,3}> ?/, ''));
      out.push('<blockquote>' + markdown(quoted.join('\n')) + '</blockquote>');
    } else if (ITEM.test(line)) {
      const result = list(lines, i);
      out.push(result.html); i = result.next;
    } else {
      const paragraph = [line.replace(/^[ \t]+/, '')];
      i++;
      while (i < lines.length && lines[i].trim() && !startsBlock(lines[i])) paragraph.push(lines[i++].replace(/^[ \t]+/, ''));
      out.push('<p>' + inline(paragraph.join('\n').trim()) + '</p>');
    }
  }
  return out.join('\n');
}

// ---------- the page shell (minima's header, footer and type, as measured on the deployed site) ----------
const SHELL_CSS = [
  'body{margin:0;font:400 16px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;color:#111;background:#fdfdfd;display:flex;min-height:100vh;flex-direction:column}',
  'h1,h2,h3,h4,h5,h6,p,blockquote,pre,ul,ol,dl,figure{margin:0 0 15px}h1,h2,h3,h4,h5,h6{font-weight:400}ul,ol{margin-left:30px}',
  'a{color:#2a7ae2;text-decoration:none}a:hover{color:#111;text-decoration:underline}',
  'code,pre{font-size:15px;border:1px solid #e8e8e8;border-radius:3px;background:#eef}code{padding:1px 5px}pre{padding:8px 12px;overflow:auto}pre code{border:0;padding:0}',
  'blockquote{color:#828282;border-left:4px solid #e8e8e8;padding-left:15px;font-style:italic}',
  '.wrapper{max-width:1400px;margin:0 auto;padding:0 16px}',   // assets/main.scss widens minima's 740 px column
  '.site-header{border-top:5px solid #424242;border-bottom:1px solid #e8e8e8;min-height:55px}.site-header .wrapper:after{content:"";display:table;clear:both}',
  '.site-title{float:left;font-size:26px;font-weight:300;line-height:54px;letter-spacing:-1px;color:#424242}.site-title:hover{text-decoration:none}',
  '.site-nav{float:right;line-height:54px}.site-nav a{color:#111;margin-left:20px}',
  '.page-content{padding:30px 0;flex:1}.page-heading,.post-title{font-size:32px;letter-spacing:-1px}.post-header{margin-bottom:30px}'
].join('');

function render(file) {
  const raw = fs.readFileSync(file, 'utf8');
  const front = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/);
  const meta = function (key) {
    return (((front || [])[1] || '').match(new RegExp('^' + key + ':\\s*(.*?)\\s*$', 'm')) || [])[1] || '';
  };
  const title = meta('title').replace(/^["']|["']$/g, '');
  let body = markdown(liquid(front ? raw.slice(front[0].length) : raw));
  if (meta('layout') === 'page') {   // minima's "page" layout puts the title above the content
    body = '<article class="post"><header class="post-header"><h1 class="post-title">' + title + '</h1></header><div class="post-content">' + body + '</div></article>';
  }
  return '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<title>' + (title || 'Preview') + ' (preview)</title><style>' + SHELL_CSS + '</style></head><body>' +
    '<header class="site-header" role="banner"><div class="wrapper"><a class="site-title" href="' + BASE + '/">' + SITE_TITLE + '</a>' +
    '<nav class="site-nav"><a class="page-link" href="' + BASE + '/about/">About</a></nav></div></header>' +
    '<main class="page-content" aria-label="Content"><div class="wrapper">' + body + '</div></main>' +
    liquid('{% include footer.html %}') + '</body></html>';
}

const server = http.createServer(function (req, res) {
  let rel = decodeURIComponent(req.url.split('?')[0]);
  if (BASE && rel.indexOf(BASE) === 0) rel = rel.slice(BASE.length);
  else if (rel === '/') { res.writeHead(302, { Location: BASE + '/' }); res.end(); return; }
  rel = rel.replace(/^\/+/, '');
  if (rel === '' || rel.endsWith('/')) rel += 'index.html';
  const file = path.resolve(ROOT, rel);
  if (file.indexOf(ROOT + path.sep) !== 0) { res.writeHead(403); res.end('no'); return; }   // never leave the repository

  const page = pageSource(rel);
  if (page && /\.html$/.test(rel)) {
    res.writeHead(200, { 'Content-Type': TYPES['.html'] });
    res.end(render(page));
  } else if (fs.existsSync(file) && fs.statSync(file).isFile()) {
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  } else {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('404: ' + rel);
  }
});

if (require.main === module) {
  server.listen(PORT, '127.0.0.1', function () {
    console.log('Preview at http://localhost:' + PORT + BASE + '/   (Ctrl+C to stop)');
  });
} else {
  module.exports = { render: render, pageSource: pageSource, markdown: markdown, liquid: liquid };   // lets a test script call them without a server
}
