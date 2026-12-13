'use strict';

const paths = {
  more: 'M5 12h.2M12 12h.2M19 12h.2',
  grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  edit: 'M4 16L17 3l4 4L8 20H4zM14 6l4 4',
  command: 'M9 9V6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3z',
  pause: 'M8 5v14M16 5v14',
  play: 'M6 4l13 8-13 8z',
  book: 'M12 6Q7 3 2 5v15q5-2 10 1 5-3 10-1V5q-5-2-10 1v15',
  private: 'M12 2l8 3v6q0 7-8 11-8-4-8-11V5zM8 11l3 3 5-6',
  pin: 'M8 3h8l-1 7 4 4H5l4-4zM12 14v7',
  sets: 'M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
  print: 'M6 8V3h12v5M6 17H3V8h18v9h-3M6 14h12v7H6zM17 11h1',
  bookmark: 'M6 4Q6 3 7 3H17Q18 3 18 4V21L12 17L6 21Z',
  history: 'M3 11a9 9 0 1 1 2 7M3 5v6h6M12 7v5l4 2',
  mute: 'M3 9h4l5-5v16l-5-5H3zM16 9l6 6m0-6-6 6',
  new: 'M12 5v14M5 12h14',
  search: 'm20 20-4-4M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0Z',
  sidebar: 'M4 5h16v14H4zM10 5v14',
  back: 'm14 5-7 7 7 7',
  forward: 'm10 5 7 7-7 7',
  up: 'm5 14 7-7 7 7',
  down: 'm5 10 7 7 7-7',
  close: 'm6 6 12 12M18 6 6 18',
  minimize: 'M6 12h12',
  maximize: 'M6 6h12v12H6z',
  restore: 'M5 9h10v10H5zM9 9V5h10v10h-4',
  reload: 'M20 5v5h-5m5 0a8 8 0 1 0 .1 4',
  settings: 'M9 4h6l.5 2.5 2 .8 2.2-1.3 2 3.5-2 1.7v2.2l2 1.6-2 3.5-2.2-1.2-2 .8L15 21H9l-.5-2.5-2-.8-2.2 1.3-2-3.5L4 13.8v-2.2L2.3 10l2-3.5 2.2 1.2 2-.8L9 4zM14.8 12.5a2.8 2.8 0 1 1-5.6 0 2.8 2.8 0 0 1 5.6 0z',
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  globe: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM3 12h18M12 3a14 14 0 0 1 0 18m0-18a14 14 0 0 0 0 18',
  link: 'M10 14 14 10m-6 7-1 1a4 4 0 0 1-6-6l4-4a4 4 0 0 1 6 0m2 8a4 4 0 0 0 6 0l4-4a4 4 0 0 0-6-6l-1 1',
  image: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15 8h.1',
  copy: 'M8 8h12v12H8zM16 8V4H4v12h4',
  cut: 'm8 10 12 9M8 14l12-9M8 8a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm0 8a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  paste: 'M8 6H5v15h14V6h-3M8 4h8v4H8z',
  undo: 'M4 11h10a5 5 0 0 1 0 10M9 6l-5 5 5 5',
  select: 'M8 4H4v4m12-4h4v4m0 8v4h-4M4 16v4h4M8 9h8m-8 3h8m-8 3h5',
  tabs: 'M4 5h16v14H4zM9 5v14M12 9h5m-5 3h5m-5 3h5',
  folder: 'M3 6h7l2 2h9v12H3z',
  enter: 'M20 5v9H5m4-4-4 4 4 4',
  lock: 'M6 10h12v10H6zM9 10V7a3 3 0 0 1 6 0v3M12 14v2'
};

// Use a local monogram so the start page never requests icons from saved sites.
function favoriteTile(item, open) {
  const tile = document.createElement('button');
  tile.type = 'button';
  tile.className = 'page-link tile';
  tile.title = item.url;
  const host = new URL(item.url).hostname.replace(/^www[.]/, '');
  const badge = document.createElement('span');
  badge.textContent = host[0].toUpperCase();
  const hue = [...host].reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) % 360, 0);
  badge.style.setProperty('--hue', String(hue));
  const title = document.createElement('strong');
  title.textContent = item.title || host;
  title.dir = 'auto';
  tile.append(badge, title);
  tile.onclick = open;
  return tile;
}

function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.65');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  const path = document.createElementNS(svg.namespaceURI, 'path');
  path.setAttribute('d', paths[name] || paths.globe);
  svg.append(path);
  return svg;
}

function applyIcons(root = document) {
  for (const element of root.querySelectorAll('[data-icon]')) {
    if (element.dataset.icon !== element.dataset.renderedIcon) {
      element.replaceChildren(icon(element.dataset.icon));
      element.dataset.renderedIcon = element.dataset.icon;
    }
  }
}

function button(label, glyph, action, className = 'icon') {
  const element = document.createElement('button');
  element.type = 'button';
  element.className = className;
  element.title = label;
  element.setAttribute('aria-label', label);
  if (action) element.dataset.action = action;
  element.append(icon(glyph));
  return element;
}
