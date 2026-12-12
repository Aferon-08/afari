'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('afari', {
  act(name, value) { ipcRenderer.send('afari:action', name, value); },
  subscribe(callback) {
    ipcRenderer.on('afari:update', (_event, data) => callback(data));
    ipcRenderer.send('afari:ready');
  }
});
