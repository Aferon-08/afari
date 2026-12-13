'use strict';

const { act, subscribe } = window.afari;
const list = document.querySelector('#tab-list');
const indicator = document.querySelector('#active-indicator');
const rows = new Map();
let model = { tabs: [] };
let dragId;

applyIcons();

document.addEventListener('click', event => {
  const target = event.target.closest('[data-action]');
  if (!target) return;
  const rect = target.getBoundingClientRect();
  act(target.dataset.action, { x: rect.left, y: rect.top });
});

document.addEventListener('pointermove', event => {
  document.body.style.setProperty('--light-x', event.clientX + 'px');
  document.body.style.setProperty('--light-y', event.clientY + 'px');
});

document.querySelector('.navigation').addEventListener('contextmenu', event => {
  event.preventDefault();
  if (model.active) act('timeline');
});

function createRow(id) {
  const row = document.createElement('div');
  row.className = 'tab-row';
  row.draggable = true;
  row.tabIndex = -1;
  row.setAttribute('role', 'tab');
  row.setAttribute('aria-selected', 'false');
  const main = document.createElement('div');
  main.className = 'tab-main';
  const picture = document.createElement('span');
  picture.className = 'favicon';
  const label = document.createElement('span');
  label.className = 'tab-label';
  main.append(picture, label);
  const close = button('Закрыть вкладку', 'close', '', 'icon tab-close');
  close.addEventListener('click', event => {
    event.stopPropagation();
    act('close-tab', id);
  });
  row.append(main, close);
  row.addEventListener('click', () => act('tab', id));
  row.addEventListener('auxclick', event => {
    if (event.button === 1) act('close-tab', id);
  });
  row.addEventListener('contextmenu', event => {
    event.preventDefault();
    act('tab-menu', { id, x: event.clientX, y: event.clientY });
  });
  row.addEventListener('keydown', event => {
    const index = model.tabs.findIndex(tab => tab.id === id);
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      act('tab', id);
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      const direction = event.key === 'ArrowUp' ? -1 : 1;
      const next = model.tabs[(index + direction + model.tabs.length) % model.tabs.length];
      const nextRow = rows.get(next.id).row;
      act('tab', next.id);
      nextRow.focus();
    } else if (event.key === 'Delete') {
      event.preventDefault();
      act('close-tab', id);
    }
  });
  row.addEventListener('dragstart', event => {
    dragId = id;
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('application/x-afari-tab', String(id));
    requestAnimationFrame(() => row.classList.add('dragging'));
  });
  row.addEventListener('dragover', event => {
    if (!dragId || dragId === id) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    const bounds = row.getBoundingClientRect();
    const after = event.clientY > bounds.top + bounds.height / 2;
    row.classList.toggle('drop-after', after);
    row.classList.toggle('drop-before', !after);
  });
  row.addEventListener('dragleave', () => row.classList.remove('drop-after', 'drop-before'));
  row.addEventListener('drop', event => {
    event.preventDefault();
    const after = row.classList.contains('drop-after');
    row.classList.remove('drop-after', 'drop-before');
    if (dragId) act('reorder', { source: dragId, target: id, after });
  });
  row.addEventListener('dragend', () => {
    dragId = null;
    row.classList.remove('dragging');
    for (const { row: item } of rows.values()) item.classList.remove('drop-before', 'drop-after');
  });
  return { row, picture, label, iconUrl: null };
}

function updateTabs(tabs, selected) {
  const ids = new Set(tabs.map(tab => tab.id));
  for (const [id, entry] of rows) {
    if (!ids.has(id)) {
      entry.row.remove();
      rows.delete(id);
    }
  }
  let previous = indicator;
  for (const tab of tabs) {
    if (!rows.has(tab.id)) rows.set(tab.id, createRow(tab.id));
    const entry = rows.get(tab.id);
    const { row, picture, label } = entry;
    if (row.previousElementSibling !== previous) previous.after(row);
    previous = row;
    let host = '';
    try { host = new URL(tab.url).hostname; } catch {}
    const title = tab.title || host || 'Страница';
    label.textContent = title;
    row.classList.toggle('paired', !!model.pair?.includes(tab.id));
    row.classList.toggle('pinned', !!tab.pinned);
    row.classList.toggle('private-tab', tab.private);
    if (tab.private) label.prepend(icon('private'));
    if (tab.pinned) label.prepend(icon('pin'));
    if (tab.muted) label.prepend(icon('mute'));
    row.classList.toggle('muted', tab.muted);
    row.title = title;
    row.setAttribute('aria-label', title);
    row.setAttribute('aria-selected', String(tab.id === selected));
    row.tabIndex = tab.id === selected ? 0 : -1;
    row.classList.toggle('loading', tab.loading);
    if (entry.iconUrl !== tab.icon) {
      entry.iconUrl = tab.icon;
      if (tab.icon) {
        const image = new Image();
        image.alt = '';
        image.addEventListener('error', () => {
          if (picture.contains(image)) picture.replaceChildren(icon('globe'));
        }, { once: true });
        image.src = tab.icon;
        picture.replaceChildren(image);
      } else {
        picture.replaceChildren(icon('globe'));
      }
    }
  }
  const active = rows.get(selected)?.row;
  indicator.classList.toggle('visible', Boolean(active));
  if (active) indicator.style.transform = 'translateY(' + active.offsetTop + 'px)';
}

const grip = document.querySelector('#divider');
let divider;
let dragFrame;
grip.onpointerdown = event => {
  if (event.button === 0) grip.setPointerCapture(event.pointerId);
};
grip.onpointermove = event => {
  if (!divider || !grip.hasPointerCapture(event.pointerId)) return;
  const { area, stacked } = divider;
  const offset = stacked ? event.clientY - area.y : event.clientX - area.x;
  const size = stacked ? area.height : area.width;
  cancelAnimationFrame(dragFrame);
  dragFrame = requestAnimationFrame(() => act('resize-pair', Math.round((offset - 5) * 100 / (size - 10))));
};
grip.ondblclick = () => act('resize-pair', 50);
grip.onkeydown = event => {
  const change = { ArrowRight: 5, ArrowDown: 5, ArrowLeft: -5, ArrowUp: -5 }[event.key];
  if (divider && change) {
    event.preventDefault();
    act('resize-pair', divider.ratio + change);
  }
};

subscribe(data => {
  if (data.type === 'divider') {
    divider = data.divider;
    grip.hidden = !divider;
    if (divider) {
      grip.classList.toggle('stacked', divider.stacked);
      grip.setAttribute('aria-orientation', divider.stacked ? 'horizontal' : 'vertical');
      grip.setAttribute('aria-valuenow', divider.ratio);
      Object.assign(grip.style, { left: divider.x + 'px', top: divider.y + 'px',
        width: divider.width + 'px', height: divider.height + 'px' });
    }
    return;
  }
  if (data.type === 'transfers') {
    const download = document.querySelector('[data-action=downloads]');
    download.classList.toggle('transferring', !!data.count);
    download.title = data.count ? 'Активных загрузок · ' + data.count : 'Загрузки · Ctrl+J';
    return;
  }
  if (data.type === 'panel') {
    document.body.classList.toggle('panel-open', data.visible);
    return;
  }
  if (data.type === 'ambient') {
    document.body.style.setProperty('--ambient', data.image ? 'url("' + data.image + '")' : 'none');
    return;
  }
  if (data.type !== 'state') return;
  const previous = model.active;
  model = data;
  document.body.dataset.accent = model.preferences.accent;
  document.body.style.setProperty('--wide-rail', (model.preferences.rail - 12) + 'px');
  document.body.classList.toggle('dense', model.preferences.dense);
  document.body.classList.toggle('home', !model.active && model.preferences.transparent);
  document.body.classList.toggle('adaptive', model.preferences.adaptive && Boolean(model.active));
  document.body.classList.toggle('still', !model.preferences.motion);
  document.body.style.setProperty('--tint', model.preferences.tint + '%');
  document.body.classList.toggle('compact', model.compact);
  const compact = document.querySelector('[data-action=compact]');
  compact.setAttribute('aria-label', model.compact ? 'Развернуть боковую панель' : 'Свернуть боковую панель');
  compact.setAttribute('aria-expanded', String(!model.compact));
  document.querySelector('[data-action=maximize]').dataset.icon = model.maximized ? 'restore' : 'maximize';
  document.querySelector('[data-action=back]').disabled = !model.back;
  document.querySelector('[data-action=forward]').disabled = !model.forward;
  document.querySelector('[data-action=reload]').disabled = !model.active;
  document.querySelector('#tab-count').textContent = model.tabs.length;
  const favorites = document.querySelector('#favorites');
  favorites.replaceChildren(...model.favorites.map(item => favoriteTile(item, () => act('favorite', item.url))));
  document.querySelector('#empty').hidden = Boolean(model.active || model.favorites.length);
  document.querySelector('#error').hidden = !model.error;
  document.querySelector('#error-description').textContent = model.error || '';
  applyIcons();
  updateTabs(model.tabs, model.active);
  if (previous !== model.active) rows.get(model.active)?.row.scrollIntoView({ block: 'nearest' });
});
