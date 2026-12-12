'use strict';

const { act, subscribe } = window.afari;
const panel = document.querySelector('#panel');
const content = document.querySelector('.panel-content');
const source = document.querySelector('#glass-source');
const scrim = document.querySelector('.scrim');
let model;
let hideTimer;
let image = '';

function node(tag, className = '', text = '') {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text) el.textContent = text;
  return el;
}

function position() {
  if (!model || panel.hidden) return;
  const width = panel.offsetWidth;
  const height = panel.offsetHeight;
  const gutter = 10;
  let left = (innerWidth - width) / 2;
  let top = model.kind === 'search' ? (innerHeight - height) * 0.39 : 66;
  if (model.kind === 'menu') {
    left = model.x + 2;
    top = model.y + 2;
    if (left + width > innerWidth - gutter) left = model.x - width;
    if (top + height > innerHeight - gutter) top = model.y - height;
  } else if (model.kind !== 'search') {
    left = innerWidth - width - 18;
  }
  left = Math.round(Math.max(gutter, Math.min(left, innerWidth - width - gutter)));
  top = Math.round(Math.max(gutter, Math.min(top, innerHeight - height - gutter)));
  panel.style.left = left + 'px';
  panel.style.top = top + 'px';
  panel.style.transformOrigin = model.kind === 'menu'
    ? Math.max(0, Math.min(width, model.x - left)) + 'px ' + Math.max(0, Math.min(height, model.y - top)) + 'px'
    : '50% 50%';
  source.style.left = model.frame.x - left - 1 + 'px';
  source.style.top = model.frame.y - top - 1 + 'px';
  source.style.width = model.frame.width + 'px';
  source.style.height = model.frame.height + 'px';
}

function drawSearch() {
  const form = node('form', 'search-form');
  form.setAttribute('role', 'search');
  const input = node('input');
  input.id = 'query';
  input.placeholder = 'Введите адрес или запрос';
  input.setAttribute('aria-label', input.placeholder);
  input.autocomplete = 'off';
  input.spellcheck = false;
  const hints = node('div', 'search-hint');
  const submit = button('Открыть · Enter', 'enter', '', 'icon submit-hint');
  submit.type = 'submit';
  submit.append(node('kbd', '', 'Enter'));
  hints.append(submit, node('kbd', '', 'Esc'));
  form.append(icon('search'), input, hints);
  form.addEventListener('submit', event => {
    event.preventDefault();
    act('submit', input.value);
  });
  content.append(form);
  input.focus({ preventScroll: true });
}

function drawMenu() {
  const menu = node('div', 'menu-list');
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', 'Контекстное меню');
  for (const group of model.groups) {
    const container = node('div', 'menu-group');
    container.setAttribute('role', 'group');
    for (const item of group) {
      const row = node('button', 'menu-item');
      row.type = 'button';
      row.setAttribute('role', 'menuitem');
      row.disabled = !item.enabled;
      row.dataset.command = item.id;
      row.append(icon(item.icon), node('span', '', item.label), node('kbd', '', item.key));
      if (!item.key) row.lastChild.remove();
      row.addEventListener('click', () => act('command', item.id));
      row.addEventListener('pointermove', () => {
        if (!row.disabled && document.activeElement !== row) row.focus({ preventScroll: true });
      });
      container.append(row);
    }
    menu.append(container);
  }
  content.append(menu);
  panel.focus({ preventScroll: true });
}

function drawSettings() {
  const header = sheetHeader('Настройки');
  const engine = node('select');
  for (const [value, label] of [['duckduckgo', 'DuckDuckGo'], ['google', 'Google'], ['bing', 'Bing']]) {
    const option = node('option', '', label);
    option.value = value;
    engine.append(option);
  }
  engine.value = model.engine;
  engine.addEventListener('change', () => act('settings-engine', engine.value));
  const engineRow = node('label', 'sheet-row', 'Поисковая система');
  engineRow.append(engine);
  const restore = node('input');
  restore.type = 'checkbox';
  restore.checked = model.restore;
  restore.addEventListener('change', () => act('settings-restore', restore.checked));
  const restoreRow = node('label', 'sheet-row', 'Восстанавливать вкладки');
  restoreRow.append(restore);
  content.append(header, engineRow, restoreRow);
  engine.focus({ preventScroll: true });
}

function sheetHeader(title) {
  const header = node('header');
  const close = button('Закрыть', 'close', '');
  close.addEventListener('click', () => act('dismiss'));
  header.append(node('h2', '', title), close);
  return header;
}

function drawDownloads() {
  if (!content.firstChild) content.append(sheetHeader('Загрузки'), node('div', 'sheet-list'));
  const list = content.querySelector('.sheet-list');
  if (!model.downloads.length) {
    list.replaceChildren(node('p', 'no-downloads', 'Загрузок пока нет.'));
    return;
  }
  const previousFocus = document.activeElement?.dataset.download;
  const rows = model.downloads.map(entry => {
    const row = node('div', 'sheet-row');
    const info = node('div', 'download-info');
    const states = {
      completed: 'Готово',
      cancelled: 'Отменено',
      interrupted: 'Прервано',
      progressing: entry.total > 0 ? Math.floor(entry.received / entry.total * 100) + '%' : 'Загружается'
    };
    info.append(node('span', '', entry.name), node('small', '', states[entry.state] || entry.state));
    row.append(info);
    if (entry.state === 'completed' || entry.state === 'progressing') {
      const completed = entry.state === 'completed';
      const action = button(completed ? 'Показать в папке' : 'Отменить загрузку', completed ? 'folder' : 'close', '');
      action.dataset.download = String(entry.id);
      action.addEventListener('click', () => act(completed ? 'download-reveal' : 'download-cancel', entry.id));
      row.append(action);
    }
    return row;
  });
  list.replaceChildren(...rows);
  if (previousFocus) list.querySelector('[data-download="' + previousFocus + '"]')?.focus({ preventScroll: true });
}

panel.tabIndex = -1;
scrim.addEventListener('pointerdown', event => {
  if (event.button === 0 || event.button === 2) act('dismiss');
});
document.addEventListener('contextmenu', event => event.preventDefault());
document.addEventListener('pointermove', event => {
  panel.style.setProperty('--light-x', event.clientX - panel.offsetLeft + 'px');
  panel.style.setProperty('--light-y', event.clientY - panel.offsetTop + 'px');
});
document.addEventListener('keydown', event => {
  if (!model) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    act('dismiss');
    return;
  }
  if (model.kind !== 'menu') return;
  const items = [...content.querySelectorAll('.menu-item:not(:disabled)')];
  if (!items.length) return;
  const index = items.indexOf(document.activeElement);
  if (event.key === 'Enter') {
    event.preventDefault();
    items[Math.max(0, index)].click();
    return;
  }
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End', 'Tab'].includes(event.key)) return;
  event.preventDefault();
  const backwards = event.key === 'ArrowUp' || (event.key === 'Tab' && event.shiftKey);
  let next = index < 0 ? (backwards ? items.length - 1 : 0) : (index + (backwards ? -1 : 1) + items.length) % items.length;
  if (event.key === 'Home') next = 0;
  if (event.key === 'End') next = items.length - 1;
  items[next].focus();
});
window.addEventListener('resize', position);

subscribe(data => {
  if (data.type === 'close') {
    panel.classList.remove('is-open');
    document.body.classList.remove('shade');
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      panel.hidden = true;
      content.replaceChildren();
      model = null;
    }, 165);
    return;
  }
  if (data.type !== 'overlay') return;
  clearTimeout(hideTimer);
  const changed = model?.revision !== data.revision;
  const downloadChanged = model?.kind === 'downloads' && JSON.stringify(model.downloads) !== JSON.stringify(data.downloads);
  model = data;
  if (data.image !== image) {
    image = data.image;
    if (image) source.src = image;
    else source.removeAttribute('src');
  }
  if (changed) {
    panel.className = 'glass floating ' + (model.kind === 'settings' || model.kind === 'downloads' ? 'sheet' : model.kind);
    panel.hidden = false;
    content.replaceChildren();
    document.body.classList.toggle('shade', model.kind !== 'menu');
    if (model.kind === 'search') drawSearch();
    if (model.kind === 'menu') drawMenu();
    if (model.kind === 'settings') drawSettings();
    if (model.kind === 'downloads') {
      drawDownloads();
      content.querySelector('header button').focus({ preventScroll: true });
    }
    position();
    requestAnimationFrame(() => {
      if (model?.revision === data.revision) panel.classList.add('is-open');
    });
  } else {
    if (downloadChanged) drawDownloads();
    position();
  }
});
