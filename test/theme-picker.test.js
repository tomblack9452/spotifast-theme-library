import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickerGroups } from '../src/js/theme-picker.js';

const themes = Array.from({ length: 50 }, (_, i) => ({ slug: `t${i}`, name: `Theme ${i}`, author: i % 2 ? 'alice' : 'bob' }));
const stats = new Map(themes.map((t, i) => [t.slug, { likes: i === 7 ? 10 : 0, downloads: i, recent: 0 }]));

test('liked themes come first, then the most popular, 30 in all', () => {
  const { list, total, shown } = pickerGroups(themes, { liked: ['t3', 'gone', 't40', 't3'], stats });
  assert.equal(list[0][0], 'Your liked themes');
  assert.deepEqual(list[0][1].map((t) => t.slug), ['t3', 't40']);
  assert.equal(list[1][0], 'Most popular');
  assert.equal(list[1][1].length, 28);
  assert.equal(list[1][1][0].slug, 't49');
  assert.ok(!list[1][1].some((t) => t.slug === 't3' || t.slug === 't40'));
  assert.ok(list[1][1].some((t) => t.slug === 't7')); // 10 likes outweigh downloads
  assert.equal(total, 50);
  assert.equal(shown, 30);
});

test('without stats the library order is kept', () => {
  const { list } = pickerGroups(themes, {});
  assert.equal(list.length, 1);
  assert.equal(list[0][0], 'Themes');
  assert.deepEqual(list[0][1].slice(0, 3).map((t) => t.slug), ['t0', 't1', 't2']);
});

test('a search covers every theme, by name or author', () => {
  const byName = pickerGroups(themes, { query: 'theme 4', stats });
  assert.equal(byName.total, 11); // 4, 40-49
  assert.equal(pickerGroups(themes, { query: 'ALICE' }).total, 25);
  assert.equal(pickerGroups(themes, { query: 'theme' }).shown, 30);
  assert.equal(pickerGroups(themes, { query: 'zzz' }).total, 0);
});
