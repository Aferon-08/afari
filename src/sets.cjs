'use strict';

const { webUrl } = require('./model.cjs');

function tabSet(name, tabs) {
  if (typeof name !== 'string' || !name.trim() || !Array.isArray(tabs)) return;
  const pages = tabs.filter(tab => tab && !tab.private && webUrl(tab.url))
    .slice(0, 60).map(tab => ({ url: webUrl(tab.url), pinned: tab.pinned === true }));
  if (pages.length) return { name: name.trim().slice(0, 64), pages };
}

function restoreSets(saved) {
  if (!Array.isArray(saved)) return [];
  return saved.slice(0, 50).map(set => tabSet(set?.name, set?.pages)).filter(Boolean);
}

module.exports = { tabSet, restoreSets };
