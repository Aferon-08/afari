'use strict';

const commands = [
  ['timeline', 'history', 'Переходы во вкладке', '', true],
  ['split', 'sidebar', 'Две страницы рядом', 'Ctrl Shift S', true],
  ['page-tools', 'image', 'Экспорт PDF, снимок и масштаб', 'Ctrl S', true],
  ['notes', 'edit', 'Заметки к страницам', 'Ctrl Shift O'],
  ['fullscreen', 'maximize', 'Полноэкранный режим', 'F11'],
  ['overview', 'grid', 'Обзор вкладок', 'Ctrl Shift A'],
  ['new', 'new', 'Новая вкладка', 'Ctrl T'],
  ['private', 'private', 'Приватная вкладка', 'Ctrl Shift N'],
  ['reopen', 'undo', 'Восстановить закрытую вкладку', 'Ctrl Shift T'],
  ['sets', 'sets', 'Наборы вкладок', 'Ctrl K'],
  ['bookmarks', 'bookmark', 'Закладки и папки', 'Ctrl B'],
  ['history', 'history', 'История', 'Ctrl H'],
  ['downloads', 'download', 'Загрузки', 'Ctrl J'],
  ['reader', 'book', 'Режим чтения', 'F9', true],
  ['books', 'book', 'Сохранённые тексты'],
  ['find', 'search', 'Найти на странице', 'Ctrl F', true],
  ['print', 'print', 'Печать страницы', 'Ctrl P', true],
  ['mute', 'mute', 'Переключить звук вкладки', 'Ctrl M', true],
  ['compact', 'sidebar', 'Свернуть или раскрыть панель'],
  ['settings', 'settings', 'Настройки и оформление']
];

function drawPalette() {
  const input = node('input', 'library-query');
  input.placeholder = 'Найти команду';
  const results = node('div', 'library-list');
  const help = node('div', 'library-info', '↑ ↓  Выбор      Enter  Выполнить      Esc  Закрыть');
  content.append(sheetHeader('Команды'), input, results, help);
  let index;
  function select(i) {
    const rows = [...results.querySelectorAll('button')];
    index = (i + rows.length) % rows.length;
    rows.forEach((row, j) => row.classList.toggle('chosen', index === j));
    rows[index]?.scrollIntoView({ block: 'nearest' });
  }
  input.oninput = () => {
    results.replaceChildren();
    for (const [action, glyph, label, keys, page] of commands) {
      if (action === 'notes' && model.private) continue;
      if (page && model.home) continue;
      if (!(label + ' ' + (keys || '') + ' ' + action).toLowerCase().includes(input.value.toLowerCase().trim())) continue;
      const row = node('button', 'page-link');
      row.append(icon(glyph), node('strong', '', label));
      if (keys) row.append(node('kbd', '', keys));
      row.onclick = () => {
        act('dismiss');
        act(action);
      };
      results.append(row);
    }
    if (!results.childElementCount) results.append(node('p', 'caption', 'Нет подходящих команд'));
    select(0);
  };
  input.onkeydown = event => {
    if (event.key === 'Enter') results.querySelector('.chosen')?.click();
    if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
      event.preventDefault();
      select(index + (event.key === 'ArrowDown' ? 1 : -1));
    }
  };
  input.oninput();
  input.focus();
}

function editBookmark(row, item, cancel) {
  const form = node('form', 'edit-bookmark');
  const title = node('input', 'library-query');
  title.placeholder = 'Название страницы';
  title.value = item.title;
  title.maxLength = 512;
  const folder = node('input', 'library-query');
  folder.placeholder = 'Название папки';
  folder.maxLength = 60;
  folder.value = item.folder || '';
  const save = button('Сохранить', 'enter');
  save.type = 'submit';
  const back = button('Отмена', 'close');
  back.onclick = cancel;
  form.append(title, folder, save, back);
  form.onsubmit = event => {
    event.preventDefault();
    act('bookmark-edit', { url: item.url, title: title.value, folder: folder.value });
  };
  row.replaceChildren(form);
  title.select();
}

function drawOverview() {
  const query = node('input', 'library-query');
  query.placeholder = 'Название или адрес';
  const scope = node('select', 'folders');
  for (const [key, name] of [['all', 'Все'], ['pin', 'Закреплённые'], ['sound', 'Со звуком'], ['duplicates', 'Дубликаты']]) {
    scope.add(new Option(name, key));
  }
  const bar = node('div', 'set-form');
  const all = node('button', 'primary', 'Выбрать все');
  bar.append(query, scope, all);
  const grid = node('div', 'tab-grid');
  const footer = node('div', 'library-info');
  content.append(sheetHeader(model.private ? 'Приватные вкладки' : 'Обзор вкладок'), bar, grid, footer);
  const selected = new Set();
  function render() {
    const seen = new Set();
    const visible = model.overview.filter(tab => {
      const duplicate = seen.has(tab.url);
      seen.add(tab.url);
      return matchesQuery(tab, query.value) && (scope.value === 'all' ||
        (scope.value === 'pin' && tab.pinned) || (scope.value === 'sound' && tab.audible) ||
        (scope.value === 'duplicates' && duplicate));
    });
    grid.replaceChildren();
    for (const tab of visible) {
      const card = node('div', 'tab-card');
      card.classList.toggle('current', tab.id === model.current);
      const visit = node('button', 'visit');
      const host = new URL(tab.url).host;
      visit.title = tab.url;
      if (tab.icon) {
        const image = new Image();
        image.src = tab.icon;
        image.alt = '';
        visit.append(image);
      } else visit.append(icon('globe'));
      visit.append(node('strong', '', tab.title || host), node('small', '', host));
      visit.onclick = () => act('organize', { action: 'visit', ids: [tab.id] });
      const pick = node('input');
      pick.type = 'checkbox';
      pick.checked = selected.has(tab.id);
      pick.setAttribute('aria-label', 'Выбрать ' + (tab.title || host));
      pick.onchange = () => {
        if (pick.checked) selected.add(tab.id);
        else selected.delete(tab.id);
        controls();
      };
      const flags = node('div', 'flags');
      if (tab.pinned) flags.append(icon('pin'));
      if (tab.muted) flags.append(icon('mute'));
      if (tab.audible) flags.append('♫');
      card.append(visit, pick, flags);
      grid.append(card);
    }
    if (!visible.length) grid.append(node('p', 'caption', 'Нет подходящих вкладок'));
    function controls() {
      const items = visible.filter(tab => selected.has(tab.id));
      all.disabled = !visible.length;
      all.textContent = items.length === visible.length && items.length ? 'Снять выбор' : 'Выбрать все';
      all.onclick = () => {
        selected.clear();
        if (items.length !== visible.length) for (const tab of visible) selected.add(tab.id);
        render();
      };
      footer.replaceChildren(node('span', '', 'Выбрано · ' + items.length));
      for (const [action, label] of [
        ['pin', items.length && items.every(t => t.pinned) ? 'Открепить' : 'Закрепить'],
        ['mute', items.length && items.every(t => t.muted) ? 'Включить звук' : 'Без звука'],
        ['save', 'В закладки'], ['close', 'Закрыть']
      ]) {
        if (action === 'save' && model.private) continue;
        const btn = node('button', '', label);
        btn.dataset.batch = action;
        btn.disabled = !items.length || (action === 'close' && items.every(t => t.pinned));
        btn.onclick = () => {
          if (action === 'close' && !btn.dataset.confirm) {
            btn.textContent = 'Закрыть ' + items.filter(t => !t.pinned).length + '?';
            btn.dataset.confirm = 'yes';
            return;
          }
          act('organize', { action, ids: items.map(t => t.id) });
          selected.clear();
        };
        footer.append(btn);
      }
    }
    controls();
  }
  query.oninput = scope.onchange = () => { selected.clear(); render(); };
  query.onkeydown = e => { if (e.key === 'Enter') grid.querySelector('.visit')?.click(); };
  refreshLibrary = render;
  render();
  query.focus();
}
