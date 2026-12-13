'use strict';

function tool(label, glyph, click) {
  const button = node('button', 'workspace-button');
  button.type = 'button';
  button.append(icon(glyph), node('span', '', label));
  button.onclick = click;
  return button;
}

function drawSplit() {
  const layout = node('div', 'workspace-grid');
  const ratio = node('input');
  ratio.type = 'range';
  ratio.min = 35;
  ratio.max = 65;
  ratio.value = model.preferences.ratio;
  const size = node('label', 'sheet-row');
  const output = node('output');
  size.append('Первая область', ratio, output);
  let stacked = model.preferences.stacked;
  const direction = tool('', 'sidebar', () => {
    stacked = !stacked;
    sync();
    act('pair-layout', { stacked });
  });
  const reset = tool('Поровну', 'tabs', () => {
    ratio.value = 50;
    apply();
  });
  const sync = () => {
    direction.querySelector('span').textContent = model.narrow ? 'Узкое окно · по вертикали' :
      stacked ? 'Расположить рядом' : 'Друг под другом';
    direction.disabled = model.narrow;
    output.textContent = ratio.value + '%';
  };
  function apply() {
    sync();
    act('pair-layout', { stacked, ratio: ratio.valueAsNumber });
  }
  ratio.oninput = apply;
  sync();
  layout.append(direction, reset);
  if (model.paired) layout.append(
    tool('Поменять местами', 'reload', () => act('pair-swap')),
    tool('Оставить одну', 'maximize', () => act('pair-end'))
  );
  const list = node('div', 'library-list');
  const choices = model.overview.filter(tab => tab.id !== model.current);
  content.append(sheetHeader('Две страницы'), layout, size, node('p', 'caption',
    choices.length ? 'Выберите соседнюю вкладку' : 'Откройте ещё одну вкладку в том же режиме.'), list);
  for (const tab of choices) {
    const row = pageRow(tab, 'tabs', false);
    row.querySelector('button').onclick = () => act('pair-with', tab.id);
    list.append(row);
  }
  list.querySelector('button')?.focus();
}

function drawPageTools() {
  const controls = node('div', 'zoom-tools');
  const level = node('button');
  level.title = 'Вернуть масштаб из настроек';
  level.onclick = () => act('zoom-reset');
  const smaller = button('Уменьшить', 'minimize');
  smaller.onclick = () => act('zoom-out');
  const larger = button('Увеличить', 'new');
  larger.onclick = () => act('zoom-in');
  controls.append(node('span', '', new URL(model.page.url).host), smaller, level, larger);
  const grid = node('div', 'workspace-grid');
  for (const [action, glyph, label] of [
    ['pdf', 'download', 'Сохранить PDF'],
    ['png', 'image', 'Снимок в PNG'],
    ['copy-image', 'copy', 'Копировать снимок'],
    ['copy-link', 'link', 'Копировать адрес']
  ]) grid.append(tool(label, glyph, () => act('export-page', action)));
  for (const [action, glyph, label] of [
    ['timeline', 'history', 'Переходы'],
    ['split', 'sidebar', model.paired ? 'Настроить области' : 'Две страницы'],
    ['reader', 'book', 'Чтение'],
    ['notes', 'edit', 'Заметки'],
    ['fullscreen', 'maximize', 'На весь экран'],
    ['find', 'search', 'Найти на странице'],
    ['print', 'print', 'Печать']
  ]) {
    if (model.private && action === 'notes') continue;
    grid.append(tool(label, glyph, () => act(action)));
  }
  const status = node('div', 'library-info');
  status.setAttribute('role', 'status');
  status.append(node('span', '', 'Снимок сохраняет видимую часть страницы. PDF включает всю страницу.'));
  content.append(sheetHeader('Инструменты'), controls, grid, status);
  refreshLibrary = () => {
    level.textContent = model.page.zoom + '%';
    smaller.disabled = model.page.zoom <= 50;
    larger.disabled = model.page.zoom >= 300;
  };
  refreshLibrary();
}

// Unsaved text lives only in this trusted renderer and never enters the profile.
const drafts = new Map();

function drawNotes() {
  const query = node('input', 'library-query');
  query.placeholder = 'Искать в заметках';
  const list = node('div', 'note-list');
  const editor = node('div', 'note-editor');
  const body = node('div', 'notebook');
  const nav = node('div');
  nav.append(query, list);
  body.append(nav, editor);
  content.append(sheetHeader('Заметки'), body);
  const notes = [...model.notes].reverse().filter(note => note.url !== model.note?.url);
  if (model.note) notes.unshift(model.note);
  let current;
  const text = node('textarea');
  text.maxLength = 20000;
  text.placeholder = 'Добавьте мысль или цитату…';
  text.setAttribute('aria-label', 'Текст заметки');
  const save = node('button', 'primary', 'Сохранить');
  save.onclick = () => {
    drafts.delete(current.url);
    act('note-save', { url: current.url, text: text.value });
  };
  const remove = button('Удалить заметку', 'close');
  remove.onclick = () => {
    if (remove.dataset.confirm) {
      drafts.delete(current.url);
      act('note-save', { url: current.url, text: '' });
    }
    else {
      remove.dataset.confirm = 'yes';
      remove.textContent = 'Да?';
    }
  };
  const status = node('small');
  const footer = node('div', 'library-info');
  footer.append(status, remove, save);
  const open = tool('Открыть страницу', 'link', () => act('note-open', current.url));
  function update() {
    const dirty = text.value !== current.text;
    status.textContent = dirty ? 'Черновик до выхода' : text.value.length + ' / 20 000';
    save.disabled = !text.value.trim();
    open.disabled = dirty || !model.notes.some(note => note.url === current.url);
    if (dirty) drafts.set(current.url, text.value);
    else drafts.delete(current.url);
  }
  text.oninput = update;
  function select(note) {
    current = note;
    text.value = drafts.get(note.url) ?? note.text;
    remove.hidden = !model.notes.some(item => item.url === note.url);
    remove.replaceChildren(icon('close'));
    delete remove.dataset.confirm;
    editor.replaceChildren(node('strong', '', note.title || note.url), node('small', '', note.url), text, footer, open);
    update();
    render();
  }
  function render() {
    list.replaceChildren();
    for (const note of notes) {
      if (!(note.title + ' ' + note.url + ' ' + note.text).toLowerCase().includes(query.value.toLowerCase())) continue;
      const row = node('button', 'page-link');
      row.classList.toggle('chosen', note === current);
      row.title = note.url;
      const label = node('span');
      label.append(node('strong', '', note.title || new URL(note.url).host), node('small', '', note.text || 'Новая заметка'));
      row.append(label);
      row.onclick = () => select(note);
      list.append(row);
    }
  }
  query.oninput = render;
  if (notes.length) {
    select(notes[0]);
    text.focus();
  } else editor.append(node('p', 'caption', 'Откройте страницу, чтобы сделать первую запись.'));
}

function drawTimeline() {
  const list = node('div', 'library-list');
  const filter = node('input', 'library-query');
  filter.placeholder = 'Поиск по переходам этой вкладки';
  content.append(sheetHeader('Переходы во вкладке'), filter, list);
  function render() {
    list.replaceChildren();
    for (const item of model.timeline.filter(entry => matchesQuery(entry, filter.value))) {
      const row = pageRow(item, 'tabs', false);
      const open = row.firstChild;
      open.lastChild.textContent = item.current ? 'Сейчас' : item.before ? 'Назад' : 'Вперёд';
      open.classList.toggle('chosen', item.current);
      open.onclick = () => act('jump', item.index);
      list.append(row);
    }
    list.querySelector('.chosen')?.scrollIntoView({ block: 'center' });
  }
  filter.oninput = render;
  filter.onkeydown = event => {
    if (event.key === 'Enter') list.querySelector('button')?.click();
  };
  render();
  filter.focus();
}

function startPanel(input) {
  const head = node('div', 'start-head');
  const brand = node('strong', '', 'Afari');
  const clock = node('time');
  head.append(brand, clock);
  const links = node('div', 'start-links');
  for (const [action, title, glyph] of [
    ['bookmarks', 'Закладки', 'bookmark'], ['sets', 'Наборы', 'sets'],
    ['books', 'Чтение', 'book'], ['notes', 'Заметки', 'edit']
  ]) links.append(tool(title, glyph, () => act(action)));
  function refresh() {
    if (!head.isConnected) return;
    clock.textContent = new Date().toLocaleString('ru', {
      weekday: 'short', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit'
    });
    setTimeout(refresh, 60000 - Date.now() % 60000);
  }
  content.prepend(head);
  content.append(links);
  const toggle = () => {
    head.hidden = links.hidden = !!input.value;
    position();
  };
  input.addEventListener('input', toggle);
  refresh();
  toggle();
}
