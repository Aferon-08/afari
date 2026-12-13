'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Library } = require('../src/library.cjs');
const { restoreProfile } = require('../src/model.cjs');

test('local library validates URLs, keeps unique bookmarks and excludes closed tabs from disk', () => {
  const page = { url: 'https://example.org/', title: 'Example' };
  const lib = new Library({ bookmarks: [page, null, page, { url: 'file:///test' }, { url: 'https://x:y@site.org' }] });
  assert.equal(lib.bookmarks.length, 1);
  lib.toggle(page);
  assert(!lib.saved(page.url));
  lib.toggle(page);
  lib.remember('recent', page);
  const saved = new Library(JSON.parse(JSON.stringify(lib)));
  assert(saved.saved(page.url));
  assert.deepEqual(saved.recent, []);
  assert.equal(restoreProfile({}).keepHistory, false);
});

test('history and closed addresses stay bounded, most recent first', () => {
  const lib = new Library();
  for (let i = 0; i < 510; i++) {
    for (const list of ['history', 'recent']) lib.remember(list, { url: 'https://example.org/' + i });
  }
  lib.remember('history', { url: 'https://example.org/50', title: 'Updated' });
  assert.equal(lib.history.length, 500);
  assert.equal(lib.history[0].title, 'Updated');
  assert.equal(lib.recent.length, 20);
  assert.equal(lib.recent.at(-1).url, 'https://example.org/490');
});
