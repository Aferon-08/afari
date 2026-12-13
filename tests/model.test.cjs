'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { webUrl, resolveInput, restoreProfile } = require('../src/model.cjs');
const { pageMenu } = require('../src/menus.cjs');

test('resolve addresses and Unicode searches using the selected engine', () => {
  assert.equal(resolveInput(' example.org/path ', 'bing'), 'https://example.org/path');
  assert.equal(resolveInput('localhost:8085/test'), 'http://localhost:8085/test');
  assert.equal(resolveInput('[::1]:4500'), 'http://[::1]:4500/');
  assert.equal(resolveInput('  '), null);
  assert.equal(new URL(resolveInput('северное сияние & лёд', 'google')).searchParams.get('q'), 'северное сияние & лёд');
});

test('accept only ordinary web origins for page navigation', () => {
  for (const url of ['file:///C:/Windows/win.ini', 'data:text/html,test', 'javascript:alert(1)', 'https://user:p@example.org', 'about:blank']) {
    assert.equal(webUrl(url), null);
    assert.equal(new URL(resolveInput(url)).hostname, 'duckduckgo.com');
  }
});

test('restore only usable tabs, maintaining order and duplicate selections', () => {
  assert.deepEqual(restoreProfile(null).tabs, []);
  const a = 'https://example.org/';
  const b = 'https://example.net/';
  const result = restoreProfile({
    activeIndex: 2, active: a,
    tabs: [{ url: a }, { url: b }, { url: a }, { url: 'file:///bad' }]
  });
  assert.deepEqual(result.tabs, [a, b, a]);
  assert.equal(result.activeIndex, 2);
});

test('context menu keeps editing commands and combines linked images with link commands', () => {
  const commands = params => pageMenu({
    selectionText: '', editFlags: { canPaste: true }, ...params
  }, { canGoBack: () => false, canGoForward: () => false }).flat();
  assert.equal(commands({}).find(item => item.id === 'back').enabled, false);
  assert.equal(commands({ isEditable: true }).find(item => item.id === 'paste').enabled, true);
  assert(commands({ selectionText: 'text' }).some(item => item.id === 'search-selection'));
  assert(commands({ mediaType: 'image', srcURL: 'https://example.org/img', linkURL: 'https://example.org/page' })
    .some(item => item.id === 'open-link'));
});

test('quick search, configurable appearance and bounds', () => {
  assert.equal(new URL(resolveInput('!yt музыка')).hostname, 'www.youtube.com');
  assert.equal(new URL(resolveInput('!ya запрос')).searchParams.get('text'), 'запрос');
  assert.equal(restoreProfile({ accent: 'unknown', rail: 999 }).rail, 320);
  assert.equal(restoreProfile({ accent: 'unknown' }).accent, 'mint');
});
