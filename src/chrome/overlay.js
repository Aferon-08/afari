'use strict';

const { act, subscribe } = window.afari;
const content = document.querySelector('.panel-content');
const scrim = document.querySelector('.scrim');
let hideTimer;
let lastRegion;
let refreshLibrary;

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
  } else if (['settings', 'library', 'sets', 'reader', 'books', 'palette', 'overview', 'split', 'page-tools', 'notes', 'timeline'].includes(model.kind)) {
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

const sectionsByList = {
  bookmarks: ['Закладки', 'bookmark', 'Добавьте страницу в закладки с помощью Ctrl+D'],
  history: ['История', 'history', 'Здесь появятся посещённые страницы'],
  recent: ['Закрытые', 'undo', 'Ctrl+Shift+T откроет последнюю закрытую вкладку'],
  tabs: ['Вкладки', 'tabs']
};

function matchesQuery(item, text) {
  return (item.title + ' ' + item.url + ' ' + (item.folder || '')).toLowerCase().includes(text.trim().toLowerCase());
}

function pageRow(item, list, removable) {
  const row = node('div', 'page-row');
  const open = node('button', 'page-link');
  open.type = 'button';
  open.title = item.url;
  const details = node('span');
  const host = new URL(item.url).host;
  const title = node('strong', '', item.title || host);
  title.dir = 'auto';
  details.append(title, node('small', '', item.url));
  open.append(icon(sectionsByList[list][1]), details);
  const target = { list, url: item.url, id: item.id };
  open.onclick = () => act('library-open', target);
  row.append(open);
  if (removable) {
    if (list !== 'bookmarks') {
      const date = new Date(item.time);
      const time = node('time', '', date.toLocaleString('ru', {
        day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'
      }));
      row.append(time);
    }
    const remove = button('Удалить из списка · ' + (item.title || host), 'close');
    remove.onclick = () => act('library-remove', target);
    row.append(remove);
  } else open.append(node('small', '', sectionsByList[list][0]));
  return row;
}

function drawBooks() {
  const read = node('button', 'primary', 'Читать текущую страницу · F9');
  read.disabled = model.home;
  read.onclick = () => act('reader');
  const list = node('div', 'library-list');
  content.append(sheetHeader('Для чтения'), read, list);
  refreshLibrary = () => {
    list.replaceChildren();
    if (!model.articles.length) list.append(node('p', 'caption', 'Откройте режим чтения и сохраните текст, чтобы читать его без интернета.'));
    for (const item of model.articles) {
      const row = pageRow(item, 'bookmarks', true);
      row.firstChild.onclick = () => act('read-saved', item.url);
      const remove = row.lastChild;
      remove.onclick = () => {
        if (remove.dataset.confirm) act('forget-text', item.url);
        else {
          remove.dataset.confirm = 'yes';
          remove.textContent = 'Да?';
        }
      };
      list.append(row);
    }
  };
  refreshLibrary();
}

function drawReader() {
  const item = model.article;
  const body = node('article', 'paper');
  body.tabIndex = 0;
  const minutes = Math.max(1, Math.ceil(item.text.split(/\s+/).length / 200));
  body.append(node('small', '', new URL(item.url).host + ' · ' + minutes + ' мин'),
    node('h1', '', item.title), node('div', '', item.text || 'На странице нет доступного текста.'));
  const toolbar = node('div', 'library-info');
  let size = 19;
  for (const [label, change] of [['А−', -2], ['А+', 2]]) {
    const control = node('button', '', label);
    control.onclick = () => {
      size = Math.max(15, Math.min(31, size + change));
      body.style.fontSize = size + 'px';
    };
    toolbar.append(control);
  }
  const light = node('button', '', 'Светлая тема');
  light.onclick = () => {
    light.textContent = body.classList.toggle('day') ? 'Тёмная тема' : 'Светлая тема';
  };
  const save = node('button');
  save.onclick = () => act('save-text');
  refreshLibrary = () => {
    const saved = model.articles.some(page => page.url === item.url);
    save.disabled = saved || !item.text || model.articles.length >= 30 || model.private;
    save.textContent = model.private ? 'Приватно' : saved ? 'Сохранено' :
      model.articles.length >= 30 ? 'Лимит 30 текстов' : 'Сохранить текст';
  };
  refreshLibrary();
  toolbar.append(light, save);
  content.append(sheetHeader('Чтение'), body, toolbar);
  body.focus();
}

function drawSets() {
  const form = node('form', 'set-form');
  const input = node('input', 'library-query');
  input.placeholder = 'Название набора';
  input.maxLength = 64;
  input.required = true;
  const save = node('button', 'primary', 'Сохранить');
  form.append(input, save);
  form.onsubmit = event => {
    event.preventDefault();
    if (input.value.trim()) act('set-save', input.value);
    input.value = '';
  };
  const list = node('div', 'library-list');
  content.append(sheetHeader('Наборы вкладок'), form, list);
  refreshLibrary = () => {
    save.disabled = !model.canSave || model.sets.length >= 50;
    list.replaceChildren();
    if (!model.sets.length) list.append(node('p', 'caption', 'Сохраните открытые страницы и вернитесь к ним одним кликом.'));
    model.sets.forEach((set, index) => {
      const row = node('div', 'page-row');
      const open = node('button', 'page-link');
      open.disabled = set.pages.length > model.available;
      const details = node('span');
      details.append(node('strong', '', set.name), node('small', '', open.disabled ?
        'Недостаточно места · максимум 60 вкладок' : set.pages.length + ' стр. · ' + set.pages.map(p => new URL(p.url).host).join(' · ')));
      open.append(icon('sets'), details);
      open.onclick = () => act('set-open', index);
      const remove = button('Удалить набор', 'close');
      remove.onclick = () => {
        if (remove.dataset.confirm) act('set-remove', index);
        else {
          remove.dataset.confirm = 'yes';
          remove.textContent = 'Да?';
        }
      };
      row.append(open, remove);
      list.append(row);
    });
  };
  refreshLibrary();
  input.focus();
}

function drawLibrary() {
  const header = sheetHeader('Библиотека');
  const nav = node('nav', 'library-tabs');
  const filter = node('input', 'library-query');
  filter.placeholder = 'Поиск по названию или адресу';
  filter.setAttribute('aria-label', filter.placeholder);
  const list = node('div', 'library-list');
  const footer = node('footer', 'library-info');
  content.append(header, nav, filter, list, footer);
  const folder = node('select', 'folders');
  folder.setAttribute('aria-label', 'Папка закладок');
  filter.after(folder);
  folder.onchange = render;
  let current = model.section;
  for (const key of ['bookmarks', 'history', 'recent']) {
    const tab = node('button');
    tab.dataset.list = key;
    tab.append(icon(sectionsByList[key][1]), sectionsByList[key][0]);
    tab.onclick = () => {
      current = key;
      filter.value = '';
      render();
      filter.focus();
    };
    nav.append(tab);
  }
  function render() {
    for (const tab of nav.children) tab.setAttribute('aria-pressed', String(tab.dataset.list === current));
    const previous = folder.value;
    folder.hidden = current !== 'bookmarks';
    const folders = [...new Set(model.library.bookmarks.map(item => item.folder).filter(Boolean))].sort();
    folder.replaceChildren(new Option('Все папки', ''), ...folders.map(name => new Option(name, name)));
    if (folders.includes(previous)) folder.value = previous;
    const items = model.library[current].filter(item => matchesQuery(item, filter.value) &&
      (folder.hidden || !folder.value || item.folder === folder.value));
    const off = current === 'history' && !model.preferences.keepHistory;
    list.replaceChildren(...items.map(item => {
      const row = pageRow(item, current, true);
      if (current === 'bookmarks') {
        const edit = button('Изменить название и папку', 'edit');
        edit.onclick = () => editBookmark(row, item, render);
        row.lastChild.before(edit);
        if (item.folder) row.querySelector('small').prepend(item.folder + ' · ');
      }
      return row;
    }));
    if (!items.length) {
      const empty = node('div', 'library-empty');
      empty.append(icon(sectionsByList[current][1]), filter.value ? 'Ничего не найдено' :
        off ? 'Запись истории выключена' : sectionsByList[current][2]);
      list.append(empty);
    }
    footer.replaceChildren(node('span', '', current === 'recent' ? 'До выхода из Afari' :
      current === 'history' ? (off ? 'Запись выключена' : 'До 500 адресов на устройстве') :
      'Сохранено · ' + model.library.bookmarks.length));
    if (current === 'bookmarks') {
      for (const [mode, label] of [['import', 'Импорт'], ['export', 'Экспорт']]) {
        const action = node('button', '', label);
        action.onclick = () => act('bookmark-transfer', mode);
        footer.append(action);
      }
    }
    if (current === 'history') {
      const settings = node('button', '', 'Настроить');
      settings.onclick = () => act('settings', 'data');
      footer.append(settings);
    }
    if (current !== 'bookmarks' && model.library[current].length && !filter.value) {
      const clear = node('button', '', 'Очистить');
      clear.onclick = () => {
        if (clear.dataset.confirm) act('library-clear', { list: current });
        else {
          clear.dataset.confirm = 'true';
          clear.textContent = 'Удалить всё?';
        }
      };
      footer.append(clear);
    }
    position();
  }
  filter.oninput = render;
  filter.onkeydown = event => {
    if (event.key === 'Enter') list.querySelector('.page-link')?.click();
    if (event.key === 'ArrowDown') list.querySelector('.page-link')?.focus();
  };
  refreshLibrary = render;
  render();
  filter.focus();
}

function suggestions(input) {
  const results = node('div', 'suggestions');
  content.append(results);
  let index = -1;
  function refresh() {
    index = -1;
    results.replaceChildren();
    const seen = new Set();
    const quick = !input.value.trim();
    results.classList.toggle('tiles', quick);
    if (quick) {
      for (const item of model.preferences.showTiles ? model.library.bookmarks.slice(0, 6) : []) {
        results.append(favoriteTile(item, () => act('library-open', { list: 'bookmarks', url: item.url })));
      }
      position();
      return;
    }
    const lists = ['tabs', 'bookmarks', 'history', 'recent'];
    for (const list of lists) {
      for (const item of model.library[list]) {
        if (seen.has(item.url) || !matchesQuery(item, input.value)) continue;
        seen.add(item.url);
        results.append(pageRow(item, list, false));
        if (seen.size === 5) break;
      }
      if (seen.size === 5) break;
    }
    position();
  }
  input.oninput = refresh;
  refreshLibrary = refresh;
  input.onkeydown = event => {
    const links = [...results.querySelectorAll('.page-link')];
    if (!links.length || event.isComposing) return;
    if (event.key === 'Enter' && index >= 0) {
      event.preventDefault();
      links[index].click();
    }
    if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
    event.preventDefault();
    const step = event.key === 'ArrowDown' ? 1 : -1;
    index = (index + step + links.length + 1) % (links.length + 1);
    if (index === links.length) index = -1;
    links.forEach((link, i) => link.classList.toggle('chosen', index === i));
    links[index]?.scrollIntoView({ block: 'nearest' });
  };
  refresh();
}

function drawSearch() {
  const form = node('form', 'search-form');
  form.setAttribute('role', 'search');
  const input = node('input');
  input.id = 'query';
  input.value = model.draft || '';
  input.placeholder = 'Введите адрес или запрос';
  input.setAttribute('aria-label', input.placeholder);
  input.autocomplete = 'off';
  input.spellcheck = false;
  const hints = node('div', 'search-hint');
  const submit = button('Открыть · Enter', 'enter', '', 'icon submit-hint');
  submit.type = 'submit';
  submit.append(node('kbd', '', 'Enter'));
  const privacy = button(model.private ? 'Обычная вкладка' : 'Приватная вкладка · Ctrl+Shift+N', 'private');
  privacy.setAttribute('aria-pressed', String(model.private));
  privacy.onclick = () => act('search-mode', input.value);
  hints.append(privacy, submit, node('kbd', '', 'Esc'));
  form.append(icon('search'), input, hints);
  form.addEventListener('submit', event => {
    event.preventDefault();
    act('submit', input.value);
  });
  content.append(form);
  if (model.private) {
    input.placeholder = 'Приватный поиск или адрес';
    content.append(node('p', 'private-hint', 'Приватная вкладка · Отдельные cookie до закрытия последней приватной вкладки. Скачанные файлы останутся на диске.'));
  }
  suggestions(input);
  if (model.home && model.preferences.startPanel && !model.private) startPanel(input);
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
    ['engine', 'Поисковая система', { duckduckgo: 'DuckDuckGo', google: 'Google', bing: 'Bing', yandex: 'Яндекс', youtube: 'YouTube', wiki: 'Википедия' }],
    ['restore', 'Восстанавливать вкладки при запуске'],
    ['startPanel', 'Дата и быстрые действия на старте'],
    ['autoSearch', 'Показывать поиск в пустом окне'],
    ['zoom', 'Масштаб страниц', [50, 200, 5, '%']]
  ]],
  ['Стекло', 'image', [
    ['accent', 'Цвет стекла', { mint: 'Мята', iris: 'Ирис', sky: 'Небо', peach: 'Персик', rose: 'Роза' }],
    ['adaptive', 'Подбирать цвет по странице'],
    ['transparent', 'Стеклянный фон без вкладок'],
    ['refraction', 'Преломление', [0, 32, 1, '%']],
    ['blur', 'Размытие', [0, 24, 1, ' px']],
    ['tint', 'Затемнение', [30, 85, 1, '%']],
    ['eco', 'Экономить энергию · до 30 кадров/с'],
    ['motion', 'Анимации интерфейса']
  ]],
  ['Вкладки', 'tabs', [
    ['dense', 'Плотный список вкладок'],
    ['rail', 'Ширина панели', [248, 320, 4, ' px']],
    ['showTiles', 'Плитки закладок на старте'],
    ['compact', 'Компактная боковая панель'],
    ['backgroundLinks', 'Открывать ссылки из меню в фоне']
  ]],
  ['Данные', 'lock', [
    ['keepHistory', 'Сохранять историю на устройстве'],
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
    const initial = model.section === 'data' ? glyph === 'lock' : index === 0;
    page.hidden = !initial;
    category.setAttribute('aria-pressed', String(initial));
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
      page.append(node('p', 'caption', 'Удаление данных удалит cookie и хранилища сайтов. Возможен выход из аккаунтов и потеря локальных черновиков.'));
      for (const scope of [model.origin, 'all'].filter(Boolean)) {
        const remove = node('button', 'primary site-clean', scope === 'all' ? 'Удалить данные всех сайтов' : 'Удалить данные ' + scope);
        remove.dataset.scope = scope;
        remove.onclick = () => {
          if (!remove.dataset.confirm) {
            remove.dataset.confirm = 'yes';
            remove.textContent = 'Подтвердить удаление · ' + (scope === 'all' ? 'все сайты' : scope);
            return;
          }
          remove.disabled = true;
          act('clear-sites', scope);
        };
        page.append(remove);
      }
      page.append(node('p', 'caption', 'Очистка кэша сохраняет файлы cookie и входы на сайты.'), clear);
    }
  });
  syncSettings();
  tabs.querySelector('[aria-pressed=true]').focus({ preventScroll: true });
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

function bytes(n) {
  const scale = n >= 1048576 ? 1048576 : n >= 1024 ? 1024 : 1;
  return (n / scale).toLocaleString('ru', { maximumFractionDigits: 1 }) +
    (scale === 1 ? ' Б' : scale === 1024 ? ' КБ' : ' МБ');
}

function drawDownloads() {
  if (!content.firstChild) {
    const footer = node('div', 'library-info');
    const clear = node('button', '', 'Очистить завершённые');
    clear.onclick = () => act('download-clear');
    footer.append(node('span'), clear);
    content.append(sheetHeader('Загрузки'), node('div', 'sheet-list'), footer);
  }
  const live = model.downloads.filter(item => item.live).length;
  content.querySelector('.library-info span').textContent = 'Активно · ' + live;
  content.querySelector('.library-info button').disabled = live === model.downloads.length;
  const list = content.querySelector('.sheet-list');
  if (!model.downloads.length) {
    list.replaceChildren(node('p', 'no-downloads', 'Загрузок пока нет.'));
    return;
  }
  const previous = document.activeElement?.dataset.download;
  const rows = model.downloads.map(entry => {
    const row = node('div', 'sheet-row');
    const info = node('div', 'download-info');
    const states = { completed: 'Готово', cancelled: 'Отменено', interrupted: 'Прервано' };
    const status = entry.paused ? 'Пауза' : states[entry.state] || bytes(entry.speed || 0) + '/с';
    const size = bytes(entry.received) + (entry.live && entry.total > 0 ? ' из ' + bytes(entry.total) : '');
    info.append(node('span', '', entry.name), node('small', '', status + ' · ' + size));
    row.append(info);
    function control(action, label, glyph) {
      const el = button(label, glyph);
      el.dataset.download = action + entry.id;
      el.onclick = () => act(action, entry.id);
      row.append(el);
    }
    if (entry.live) {
      const bar = node('progress');
      if (entry.total > 0) bar.value = entry.received / entry.total;
      info.append(bar);
      const resume = entry.paused || entry.state === 'interrupted';
      control('download-pause', resume ? 'Продолжить' : 'Пауза', resume ? 'play' : 'pause');
      control('download-cancel', 'Отменить загрузку', 'close');
    } else if (entry.state === 'completed') control('download-reveal', 'Показать в папке', 'folder');
    return row;
  });
  list.replaceChildren(...rows);
  if (previous) list.querySelector('[data-download="' + previous + '"]')?.focus({ preventScroll: true });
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
  if (data.type === 'save-note') {
    content.querySelector('.note-editor .primary')?.click();
    return;
  }
  if (data.type === 'notice') {
    const status = content.querySelector('.library-info span');
    if (status) status.textContent = data.message;
    return;
  }
  if (data.type === 'frame') return scheduleFrame(data.image);
  if (data.type === 'preferences' && model) {
    model.preferences = data.preferences;
    applyMaterial();
    syncSettings();
    return;
  }
  if (data.type === 'sites-cleared' && data.revision === model?.revision) {
    const control = [...content.querySelectorAll('.site-clean')].find(el => el.dataset.scope === data.payload);
    if (control) {
      control.textContent = data.ok ? 'Данные удалены' : 'Повторить удаление';
      control.disabled = data.ok;
    }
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
      refreshLibrary = null;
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
    refreshLibrary = null;
    pointer = { x: 0, y: 0 };
    pendingFrame = null;
    bitmap.clearRect(0, 0, texture.width, texture.height);
  }
  applyMaterial();
  scheduleFrame(data.image);
  panel.dataset.kind = model.kind;
  if (changed) {
    panel.className = 'glass floating ' + (['settings', 'downloads', 'library', 'sets', 'reader', 'books', 'palette', 'overview', 'split', 'page-tools', 'notes', 'timeline'].includes(model.kind) ? 'sheet' : model.kind);
    panel.classList.toggle('incognito', model.private);
    panel.hidden = false;
    content.replaceChildren();
    document.body.classList.toggle('shade', model.kind !== 'menu' && Boolean(data.image));
    if (model.kind === 'timeline') drawTimeline();
    if (model.kind === 'split') drawSplit();
    if (model.kind === 'page-tools') drawPageTools();
    if (model.kind === 'notes') drawNotes();
    if (model.kind === 'palette') drawPalette();
    if (model.kind === 'overview') drawOverview();
    if (model.kind === 'reader') drawReader();
    if (model.kind === 'books') drawBooks();
    if (model.kind === 'sets') drawSets();
    if (model.kind === 'library') drawLibrary();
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
    refreshLibrary?.();
    if (downloadChanged) drawDownloads();
    position();
  }
});
