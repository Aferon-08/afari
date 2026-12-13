'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { panes, restorePair, restoreNotes, restoreZoom } = require('../src/workspace.cjs');

test('both split axes preserve the full area, gap and minimum size', () => {
  for (const stacked of [true, false]) for (const ratio of [10, 35, 50, 65, 98]) {
    const area = { x: 66, y: 10, width: 851, height: 632 };
    const [a, b] = panes(area, ratio, stacked);
    const size = stacked ? 'height' : 'width';
    const axis = stacked ? 'y' : 'x';
    assert.equal(a[size] + 10 + b[size], area[size]);
    assert.equal(b[axis], a[axis] + a[size] + 10);
    assert(Math.min(a[size], b[size]) >= Math.floor((area[size] - 10) * .35));
  }
});

test('restore only distinct regular tabs with one active', () => {
  const tabs = [{}, {}, { private: true }];
  assert.deepEqual(restorePair([1, 0], tabs, tabs[0]), [tabs[1], tabs[0]]);
  for (const ids of [[0, 2], [1, 1], [1, 4], null, [0]]) assert(!restorePair(ids, tabs, tabs[1]));
});

test('validate saved notes and per-host zoom', () => {
  const notes = restoreNotes([null, { url: 'file:///bad', text: 'a' }, { url: 'https://a.org', text: 'x'.repeat(21000) }]);
  assert.equal(notes.size, 1);
  assert.equal(notes.get('https://a.org/').text.length, 20000);
  assert.deepEqual([...restoreZoom([null, ['a', 150], ['b', -1], ['c', 501]])], [['a', 150]]);
});
