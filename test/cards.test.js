import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cardHTML, escapeHtml, themeUrl } from '../src/js/cards.js';
import { resolvePalette } from '../src/js/theme-format.js';

const theme = (over = {}) => ({ slug: 'x', name: 'X', palette: resolvePalette({}), file: 'themes/x.json', ...over });

test('theme names are escaped in card markup', () => {
  const html = cardHTML(theme({ name: '<img src=x onerror=alert(1)> "&\'' }));
  assert.ok(!html.includes('<img'));
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt; &quot;&amp;&#39;'));
});

test('cards link to the theme page and download the file directly', () => {
  const html = cardHTML(theme({ slug: 'gore-red' }));
  assert.match(html, /href="theme\.html\?theme=gore-red"/);
  assert.match(html, /<a class="btn-card-download" href="themes\/x\.json" download="gore-red\.json"/);
  assert.equal((html.match(/<i style="background:var\(--/g) || []).length, 5);
});

test('invalid slugs are refused', () => {
  assert.throws(() => cardHTML(theme({ slug: '"><script>' })));
});

test('helpers', () => {
  assert.equal(escapeHtml('<a>'), '&lt;a&gt;');
  assert.equal(themeUrl('a-b', '../'), '../theme.html?theme=a-b');
});
