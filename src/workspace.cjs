'use strict';

const { webUrl } = require('./model.cjs');

function panes(bounds, ratio, stacked) {
  const size = stacked ? 'height' : 'width';
  const axis = stacked ? 'y' : 'x';
  const available = bounds[size] - 10;
  const first = Math.round(available * Math.max(.35, Math.min(.65, ratio / 100)));
  return [
    { ...bounds, [size]: first },
    { ...bounds, [axis]: bounds[axis] + first + 10, [size]: available - first }
  ];
}

function restorePair(data, tabs, active) {
  if (!Array.isArray(data) || data.length !== 2 || !data.every(Number.isInteger)) return;
  const pair = data.map(index => tabs[index]);
  if (pair.every(Boolean) && pair[0] !== pair[1] && pair.includes(active) && pair.every(tab => !tab.private)) return pair;
}

function restoreNotes(data) {
  const notes = new Map();
  if (Array.isArray(data)) {
    for (const item of data) {
      const url = webUrl(item?.url);
      if (url && typeof item.text === 'string' && item.text.trim()) {
        notes.set(url, { url, title: String(item.title || url).slice(0, 512), text: item.text.slice(0, 20000) });
      }
    }
  }
  return notes;
}

function restoreZoom(data) {
  if (!Array.isArray(data)) return new Map();
  return new Map(data.filter(pair => Array.isArray(pair) && typeof pair[0] === 'string' &&
    Number.isInteger(pair[1]) && pair[1] >= 50 && pair[1] <= 300));
}

module.exports = { panes, restorePair, restoreNotes, restoreZoom };
