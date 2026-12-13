'use strict';

const item = (id, label, icon, key = '', enabled = true) => ({ id, label, icon, key, enabled });

function pageMenu(params, navigation, incognito) {
  const groups = [];
  if (params.linkURL) {
    groups.push([
      item('open-link', 'Открыть в новой вкладке', 'new'),
      item('copy-link', 'Копировать адрес ссылки', 'link')
    ]);
  }
  if (params.mediaType === 'image' && params.srcURL) {
    groups.push([
      item('open-image', 'Открыть изображение', 'image'),
      item('copy-image', 'Копировать изображение', 'copy'),
      item('copy-image-url', 'Копировать адрес изображения', 'link'),
      item('save-image', 'Сохранить изображение', 'download')
    ]);
  }
  if (params.isEditable) {
    groups.push([
      item('undo', 'Отменить', 'undo', 'Ctrl+Z', params.editFlags.canUndo),
      item('cut', 'Вырезать', 'cut', 'Ctrl+X', params.editFlags.canCut),
      item('copy', 'Копировать', 'copy', 'Ctrl+C', params.editFlags.canCopy),
      item('paste', 'Вставить', 'paste', 'Ctrl+V', params.editFlags.canPaste),
      item('select-all', 'Выделить всё', 'select', 'Ctrl+A', params.editFlags.canSelectAll)
    ]);
  } else if (params.selectionText.trim()) {
    groups.push([
      item('copy', 'Копировать', 'copy', 'Ctrl+C', params.editFlags.canCopy),
      ...(!incognito ? [item('quote', 'В заметку к странице', 'edit')] : []),
      item('reader', 'Читать выделенное', 'book', 'F9'),
      item('search-selection', 'Найти выделенный текст', 'search')
    ]);
  }
  if (!groups.length) {
    groups.push([
      item('back', 'Назад', 'back', 'Alt+←', navigation.canGoBack()),
      item('forward', 'Вперёд', 'forward', 'Alt+→', navigation.canGoForward()),
      item('reload', 'Обновить страницу', 'reload', 'Ctrl+R')
    ], [
      item('copy-page', 'Копировать адрес страницы', 'link'),
      item('reader', 'Режим чтения', 'book', 'F9'),
      item('find', 'Найти на странице', 'search', 'Ctrl+F'),
      item('page-tools', 'Инструменты страницы', 'image', 'Ctrl+S'),
      item('print', 'Печать', 'print', 'Ctrl+P'),
      item('save-page', 'Загрузить страницу', 'download')
    ]);
  }
  return groups;
}

function tabMenu(canCloseOthers, muted, pinned, canPair) {
  return [[
    item('pair-with', 'Открыть рядом', 'sidebar', '', canPair),
    item('pin', pinned ? 'Открепить вкладку' : 'Закрепить вкладку', 'pin'),
    item('mute', muted ? 'Включить звук' : 'Выключить звук', 'mute', 'Ctrl+M'),
    item('duplicate', 'Дублировать вкладку', 'copy'),
    item('copy-tab-url', 'Копировать адрес вкладки', 'link')
  ], [
    item('move-left', 'Поднять вкладку', 'up'),
    item('move-right', 'Опустить вкладку', 'down'),
    item('close-others', 'Закрыть другие вкладки', 'tabs', '', canCloseOthers),
    item('close-tab', 'Закрыть вкладку', 'close', 'Ctrl+W')
  ]];
}

module.exports = { pageMenu, tabMenu };
