'use strict';

const { act, subscribe } = window.afari;
const panel = document.querySelector('#panel');
const content = document.querySelector('.panel-content');
const source = document.querySelector('#glass-source');
const scrim = document.querySelector('.scrim');
let model;
let hideTimer;
const context = source.getContext('2d');
const texture = document.createElement('canvas');
const bitmap = texture.getContext('2d');
let pendingFrame;
let region;
let lastRegion;
let drawing = false;
let pointer = { x: 0, y: 0 };

function scheduleFrame(frame) {
  if (frame) pendingFrame = frame;
  if (drawing) return;
  drawing = true;
  requestAnimationFrame(() => {
    drawing = false;
    if (!model || panel.hidden) return;
    if (pendingFrame) {
      const { pixels, width, height } = pendingFrame;
      region = pendingFrame.region;
      pendingFrame = null;
      if (texture.width !== width || texture.height !== height) {
        texture.width = width;
        texture.height = height;
      }
      // Electron uses premultiplied BGRA on Windows and Linux.
      const rgba = new Uint8ClampedArray(pixels.buffer, pixels.byteOffset, pixels.byteLength);
      for (let i = 0; i < rgba.length; i += 4) {
        const blue = rgba[i];
        rgba[i] = rgba[i + 2];
        rgba[i + 2] = blue;
      }
      bitmap.putImageData(new ImageData(rgba, width, height), 0, 0);
    }
    const { frame, preferences } = model;
    const w = panel.clientWidth + 48;
    const h = panel.clientHeight + 48;
    if (source.width !== w || source.height !== h) {
      source.width = w;
      source.height = h;
    }
    context.clearRect(0, 0, w, h);
    const strength = preferences.refraction / 100;
    const dx = preferences.motion ? pointer.x * strength : 0;
    const dy = preferences.motion ? pointer.y * strength : 0;
    const x = frame.x + (region?.x || 0) - panel.offsetLeft + 23;
    const y = frame.y + (region?.y || 0) - panel.offsetTop + 23;
    // Increase magnification progressively towards the bevel.
    for (let ring = 0; ring < 4; ring++) {
      const scale = 1 + strength * (1.7 - ring * .4);
      const inset = ring ? 18 + ring * 7 : 0;
      context.save();
      context.beginPath();
      context.roundRect(inset, inset, w - inset * 2, h - inset * 2, 20);
      context.clip();
      context.translate(w / 2 + dx, h / 2 + dy);
      context.scale(scale, scale);
      context.drawImage(texture, x - w / 2, y - h / 2, region?.width || frame.width, region?.height || frame.height);
      context.restore();
      if (!strength) break;
    }
  });
}

function applyMaterial() {
  const prefs = model.preferences;
  document.body.classList.toggle('still', !prefs.motion);
  document.body.classList.toggle('clear-home', model.home && prefs.transparent);
  panel.style.setProperty('--blur', prefs.blur + 'px');
  panel.style.setProperty('--tint', prefs.tint + '%');
  scheduleFrame();
}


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
  } else if (model.kind === 'settings') {
    top = (innerHeight - height) / 2;
  } else if (model.kind !== 'search') {
    left = model.x ?? 19;
    top = (model.y ?? (innerHeight - 55)) - height - 8;
  }
  left = Math.round(Math.max(gutter, Math.min(left, innerWidth - width - gutter)));
  top = Math.round(Math.max(gutter, Math.min(top, innerHeight - height - gutter)));
  const bounds = { revision: model.revision, x: left, y: top, width, height };
  const key = JSON.stringify([bounds, model.frame]);
  if (lastRegion !== key) {
    lastRegion = key;
    act('lens-region', bounds);
  }
  panel.style.left = left + 'px';
  panel.style.top = top + 'px';
  panel.style.transformOrigin = model.kind === 'menu'
    ? Math.max(0, Math.min(width, model.x - left)) + 'px ' + Math.max(0, Math.min(height, model.y - top)) + 'px'
    : '50% 50%';
  scheduleFrame();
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

const sections = [
  ['Основные', 'settings', [
    ['engine', 'Поисковая система', { duckduckgo: 'DuckDuckGo', google: 'Google', bing: 'Bing' }],
    ['restore', 'Восстанавливать вкладки при запуске'],
    ['autoSearch', 'Показывать поиск в пустом окне'],
    ['zoom', 'Масштаб страниц', [50, 200, 5, '%']]
  ]],
  ['Стекло', 'image', [
    ['adaptive', 'Подбирать цвет по странице'],
    ['transparent', 'Стеклянный фон без вкладок'],
    ['refraction', 'Преломление', [0, 32, 1, '%']],
    ['blur', 'Размытие', [0, 24, 1, ' px']],
    ['tint', 'Затемнение', [30, 85, 1, '%']],
    ['motion', 'Анимации интерфейса']
  ]],
  ['Вкладки', 'tabs', [
    ['compact', 'Компактная боковая панель'],
    ['backgroundLinks', 'Открывать ссылки из меню в фоне']
  ]],
  ['Данные', 'lock', [
    ['askDownload', 'Спрашивать, куда сохранять файлы'],
    ['spellcheck', 'Проверять орфографию на сайтах']
  ]]
];

function drawSettings() {
  const tabs = node('nav', 'categories');
  const pages = node('div', 'settings-pages');
  const reset = node('button', 'primary', 'Сбросить настройки');
  reset.type = 'button';
  reset.onclick = () => {
    if (reset.dataset.confirm) {
      act('preferences', null);
      reset.textContent = 'Сбросить настройки';
      delete reset.dataset.confirm;
    } else {
      reset.dataset.confirm = 'yes';
      reset.textContent = 'Подтвердить сброс';
    }
  };
  content.append(sheetHeader('Настройки'), tabs, pages, reset);
  sections.forEach(([name, glyph, fields], index) => {
    const category = node('button', 'category');
    category.append(icon(glyph), name);
    tabs.append(category);
    const page = node('section');
    pages.append(page);
    category.onclick = () => {
      for (const other of pages.children) other.hidden = other !== page;
      for (const other of tabs.children) other.setAttribute('aria-pressed', String(other === category));
      position();
    };
    page.hidden = index !== 0;
    category.setAttribute('aria-pressed', String(index === 0));
    for (const [key, label, spec] of fields) {
      const row = node('label', 'sheet-row', label);
      const slider = Array.isArray(spec);
      const control = node(!spec || slider ? 'input' : 'select');
      control.dataset.pref = key;
      if (!spec) control.type = 'checkbox';
      else if (slider) {
        const [min, max, step, unit] = spec;
        Object.assign(control, { type: 'range', min, max, step });
        control.dataset.unit = unit;
      } else {
        for (const [value, text] of Object.entries(spec)) control.add(new Option(text, value));
      }
      control.oninput = () => {
        const value = slider ? control.valueAsNumber : spec ? control.value : control.checked;
        if (slider) control.nextElementSibling.textContent = value + control.dataset.unit;
        act('preferences', { [key]: value });
      };
      row.append(control);
      if (slider) row.append(node('output'));
      page.append(row);
    }
    if (name === 'Данные') {
      const clear = node('button', 'primary', 'Очистить кэш');
      clear.id = 'clear-cache';
      clear.onclick = () => {
        clear.disabled = true;
        act('clear-cache');
      };
      page.append(node('p', 'caption', 'Очистка кэша сохраняет файлы cookie и входы на сайты.'), clear);
    }
  });
  syncSettings();
  tabs.firstChild.focus({ preventScroll: true });
}

function syncSettings() {
  for (const control of content.querySelectorAll('[data-pref]')) {
    const value = model.preferences[control.dataset.pref];
    if (control.type === 'checkbox') control.checked = value;
    else control.value = value;
    if (control.type === 'range') control.nextElementSibling.textContent = value + control.dataset.unit;
  }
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
  if (model?.preferences.motion) {
    pointer.x = (event.clientX - panel.offsetLeft - panel.clientWidth / 2) * .26;
    pointer.y = (event.clientY - panel.offsetTop - panel.clientHeight / 2) * .26;
    scheduleFrame();
  }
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
  if (data.type === 'frame') return scheduleFrame(data.image);
  if (data.type === 'preferences' && model) {
    model.preferences = data.preferences;
    applyMaterial();
    syncSettings();
    return;
  }
  if (data.type === 'cache') {
    const clear = document.querySelector('#clear-cache');
    if (clear) {
      clear.disabled = false;
      clear.textContent = data.ok ? 'Кэш очищен' : 'Повторить очистку';
    }
    return;
  }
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
  if (changed) {
    pointer = { x: 0, y: 0 };
    pendingFrame = null;
    bitmap.clearRect(0, 0, texture.width, texture.height);
  }
  applyMaterial();
  scheduleFrame(data.image);
  panel.dataset.kind = model.kind;
  if (changed) {
    panel.className = 'glass floating ' + (model.kind === 'settings' || model.kind === 'downloads' ? 'sheet' : model.kind);
    panel.hidden = false;
    content.replaceChildren();
    document.body.classList.toggle('shade', model.kind !== 'menu' && Boolean(data.image));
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
