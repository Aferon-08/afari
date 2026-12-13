'use strict';

const { app, screen, BrowserWindow, WebContentsView, Menu, clipboard, ipcMain, session, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { options, webUrl, searchUrl, resolveInput, restoreProfile } = require('./model.cjs');
const { pageMenu, tabMenu } = require('./menus.cjs');
const { readFavicon } = require('./favicon.cjs');

const { Library } = require('./library.cjs');

const { tabSet, restoreSets } = require('./sets.cjs');
const { article, restoreArticles } = require('./reader.cjs');
const { transferBookmarks, organize } = require('./organizer.cjs');
const { panes, restorePair, restoreNotes, restoreZoom } = require('./workspace.cjs');
const { exportPage } = require('./export.cjs');
const smoke = !app.isPackaged && process.argv.includes('--afari-smoke');
if (smoke && process.env.AFARI_TEST_PROFILE) app.setPath('userData', process.env.AFARI_TEST_PROFILE);
app.enableSandbox();
if (process.platform === 'win32') app.setAppUserModelId('io.afari.browser');
Menu.setApplicationMenu(null);

const uiPreferences = {
  preload: path.join(__dirname, 'preload.cjs'),
  contextIsolation: true,
  sandbox: true,
  nodeIntegration: false,
  devTools: false,
  spellcheck: false
};

class Browser {
  constructor() {
    this.tabs = [];
    this.downloads = [];
    this.serial = 0;
    this.active = null;
    this.overlay = null;
    this.overlayRevision = 0;
    this.armed = false;
    this.closed = false;
    this.pendingClose = null;
    this.lastAmbient = '';
    this.frame = { x: 0, y: 0, width: 0, height: 0 };
    this.profileFile = path.join(app.getPath('userData'), 'afari-state.json');
    let saved;
    try {
      saved = JSON.parse(fs.readFileSync(this.profileFile, 'utf8'));
    } catch (error) {
      if (error.code !== 'ENOENT') console.error('Unable to read Afari state:', error.message);
    }
    this.preferences = restoreProfile(saved);
    this.notes = restoreNotes(saved?.notes);
    this.siteZoom = restoreZoom(saved?.siteZoom);
    this.pair = null;
    this.articles = restoreArticles(saved?.articles);
    this.sets = restoreSets(saved?.sets);
    this.library = new Library(saved?.library);
    this.railWidth = this.preferences.compact ? 66 : this.preferences.rail;
    this.webSession = session.fromPartition('persist:afari-sites');
    this.configureSession(this.webSession);

    const workArea = screen.getPrimaryDisplay().workAreaSize;
    this.win = new BrowserWindow({
      width: Math.min(workArea.width, Number.isInteger(saved?.width) ? Math.max(720, saved.width) : 1320),
      height: Math.min(workArea.height, Number.isInteger(saved?.height) ? Math.max(480, saved.height) : 860),
      minWidth: 720, minHeight: 480,
      frame: false, show: false,
      // Let DWM composite the desktop behind the translucent renderer.
      ...(process.platform === 'win32' ? { backgroundMaterial: 'acrylic' } : {}),
      backgroundColor: '#00000000',
      title: 'Afari',
      icon: path.join(__dirname, 'chrome', 'icon.png'),
      webPreferences: uiPreferences
    });
    this.bar = new WebContentsView({ webPreferences: uiPreferences });
    this.bar.setBackgroundColor('#00000000');
    this.bar.setBorderRadius(19);
    this.location = this.bar.webContents;
    this.layer = new WebContentsView({ webPreferences: uiPreferences });
    this.layer.setBackgroundColor('#00000000');
    this.layer.setVisible(false);
    this.win.contentView.addChildView(this.bar);
    this.win.contentView.addChildView(this.layer);
    this.chrome = this.win.webContents;
    this.popup = this.layer.webContents;

    for (const contents of [this.chrome, this.popup, this.location]) {
      contents.on('will-frame-navigate', event => event.preventDefault());
      contents.setWindowOpenHandler(() => ({ action: 'deny' }));
      contents.on('before-input-event', (event, input) => this.shortcut(event, input));
    }
    const trusted = (event, contents) => event.sender === contents
      && event.senderFrame === contents.mainFrame;
    ipcMain.on('afari:ready', event => {
      if (trusted(event, this.chrome)) this.send(this.chrome, { type: 'divider', divider: this.divider });
      if (trusted(event, this.location)) this.addressSample = null;
      if (trusted(event, this.chrome) || trusted(event, this.location)) this.update();
      if (trusted(event, this.popup) && this.overlay) this.sendOverlay();
    });
    ipcMain.on('afari:action', (event, action, payload) => {
      if (trusted(event, this.chrome) || trusted(event, this.popup) || trusted(event, this.location)) this.act(action, payload);
    });

    this.location.loadFile(path.join(__dirname, 'chrome', 'address.html'));
    this.chrome.loadFile(path.join(__dirname, 'chrome', 'index.html'));
    this.popup.loadFile(path.join(__dirname, 'chrome', 'overlay.html'));
    for (const event of ['enter-full-screen', 'leave-full-screen']) {
      this.win.on(event, () => { this.layout(); this.update(); });
    }
    this.win.on('resize', () => this.layout());
    this.win.on('maximize', () => this.update());
    this.win.on('unmaximize', () => this.update());
    this.win.on('focus', () => this.update());
    this.win.on('close', () => {
      this.closed = true;
      clearTimeout(this.saveTimer);
      clearTimeout(this.pendingClose);
      this.stopFrames();
      clearInterval(this.ambientTimer);
      clearTimeout(this.addressTimer);
      clearTimeout(this.railTimer);
      this.save();
    });
    this.win.on('closed', () => {
      for (const tab of this.tabs) tab.contents.close();
      this.popup.close();
      this.location.close();
    });
    this.win.once('ready-to-show', () => {
      if (saved?.maximized) this.win.maximize();
      this.win.show();
      this.armed = true;
      if (!this.active && this.preferences.autoSearch) this.openOverlay('search');
      else this.focusPage();
    });

    if (this.preferences.restore) {
      const urls = this.preferences.tabs;
      urls.forEach((url, i) => {
        const tab = this.createTab(url, false);
        tab.pinned = saved?.tabs?.[i]?.pinned === true;
      });
      if (urls.length) {
        this.selectTab(this.tabs[this.preferences.activeIndex] || this.tabs[0]);
        const pair = restorePair(saved?.pair, this.tabs, this.active);
        if (pair) this.setPair(pair);
      }
    }
    this.layout();
    this.captureAddress();
    this.ambientTimer = setInterval(() => this.captureAmbient(), 600);
  }

  send(contents, data) {
    if (!contents.isDestroyed()) contents.send('afari:update', data);
  }

  update() {
    if (this.closed) return;
    const active = this.active;
    const nav = active?.contents.navigationHistory;
    this.send(this.location, { type: 'location', private: !!active?.private, active: active?.id, bookmarked: this.library.saved(active?.url), url: active?.url || '',
      preferences: options(this.preferences), error: Boolean(active?.error) });
    this.send(this.chrome, {
      type: 'state', preferences: options(this.preferences),
      tabs: this.tabs.map(({ id, url, title, icon, loading, pinned, private: incognito, contents }) => ({ private: incognito, id, url, title, icon, loading, pinned, muted: contents.isAudioMuted() })),
      active: active?.id, pair: this.pair?.map(tab => tab.id),
      favorites: active || !this.preferences.showTiles ? [] : this.library.bookmarks.slice(0, 6),
      back: nav?.canGoBack(),
      forward: nav?.canGoForward(),
      error: active?.error,
      compact: this.preferences.compact,
      maximized: this.win.isMaximized()
    });
  }

  // A native child view has a rectangular clip. Keep the viewport fixed while
  // the rail moves, then resize it once to avoid repeated page reflows.
  layout() {
    if (this.closed) return;
    const [width, height] = this.win.getContentSize();
    const x = this.win.isFullScreen() && this.active && !this.active.error ? 0 : this.railWidth;
    const area = !x ? { x: 0, y: 0, width, height } : { x, y: 10, width: Math.max(0, width - x - 12), height: Math.max(0, height - 22) };
    let next = area;
    let divider;
    if (this.pair) {
      const stacked = this.preferences.stacked || area.width < 630;
      const bounds = panes(area, this.preferences.ratio, stacked);
      divider = { area, stacked, ratio: this.preferences.ratio,
        x: stacked ? area.x : bounds[1].x - 10, y: stacked ? bounds[1].y - 10 : area.y,
        width: stacked ? area.width : 10, height: stacked ? 10 : area.height };
      this.pair.forEach((tab, i) => {
        if (tab === this.active) next = bounds[i];
        else {
          tab.view.setBounds(bounds[i]);
          tab.view.setVisible(true);
        }
      });
    }
    if (divider || this.divider) this.send(this.chrome, { type: 'divider', divider });
    this.divider = divider;
    const changed = Object.keys(next).some(key => this.frame[key] !== next[key]);
    if (changed) {
      this.frame = next;
      this.lastBackdrop = null;
      if (this.overlay) this.captureBackdrop();
    }
    if (this.active) {
      this.active.view.setBounds(this.frame);
      this.active.view.setVisible(!this.active.error);
    }
    const barWidth = Math.min(608, next.width - (this.pair ? 14 : 64));
    this.bar.setBounds({ x: next.x + Math.round((next.width - barWidth) / 2), y: next.y + 9, width: barWidth, height: 38 });
    this.layer.setBounds({ x: 0, y: 0, width, height });
    if (this.overlay && changed) this.sendOverlay();
  }

  configureSession(sites, incognito = false) {
    sites.setSpellCheckerEnabled(!incognito && this.preferences.spellcheck);
    sites.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    sites.setPermissionCheckHandler(() => false);
    sites.setDisplayMediaRequestHandler((_request, callback) => callback({}));
    sites.on('will-download', (_event, download) => this.trackDownload(download, incognito));
  }

  privateSites() {
    if (!this.privateSession) {
      this.privateSession = session.fromPartition('private-' + (++this.serial), { cache: false });
      this.configureSession(this.privateSession, true);
    }
    return this.privateSession;
  }

  createTab(url, select = true, incognito = false) {
    if (!webUrl(url) || this.tabs.length >= 60) return;
    const view = new WebContentsView({
      webPreferences: {
        session: incognito ? this.privateSites() : this.webSession,
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        webSecurity: true,
        devTools: false
      }
    });
    view.setBackgroundColor('#ffffff');
    view.setBorderRadius(12);
    const contents = view.webContents;
    const tab = { private: incognito, id: ++this.serial, view, contents, url, title: '', icon: '', loading: false, error: '' };
    this.tabs.push(tab);

    const change = () => {
      if (!this.tabs.includes(tab)) return;
      this.update();
      this.scheduleSave();
    };
    const didNavigate = (_event, newUrl) => {
      const safe = webUrl(newUrl);
      if (safe) {
        this.stopFind(tab);
        tab.url = safe;
        if (!incognito && this.preferences.keepHistory) this.library.remember('history', tab);
      }
      if (safe && tab.zoomHost !== new URL(safe).hostname) {
        tab.zoomHost = new URL(safe).hostname;
        contents.setZoomFactor(this.zoomFor(tab) / 100);
      }
      tab.error = '';
      if (tab === this.active) this.layout();
      change();
    };
    contents.on('will-frame-navigate', (event, details) => {
      // Electron places navigation details on the event in newer releases.
      const navigation = details && typeof details === 'object' ? details : event;
      if (navigation.isMainFrame && !webUrl(navigation.url)) event.preventDefault();
    });
    contents.on('will-redirect', (event, url) => {
      if (typeof url === 'string' && !webUrl(url)) event.preventDefault();
      else if (event.url && !webUrl(event.url)) event.preventDefault();
    });
    contents.setWindowOpenHandler(({ url: target, disposition }) => {
      if (webUrl(target)) {
        this.createTab(target, disposition !== 'background-tab', incognito);
        if (disposition !== 'background-tab') this.closeOverlay();
      }
      return { action: 'deny' };
    });
    contents.on('will-attach-webview', event => event.preventDefault());
    contents.on('did-navigate', didNavigate);
    contents.on('did-navigate-in-page', (event, url, main) => {
      if (main) didNavigate(event, url);
    });
    contents.on('page-title-updated', (_event, title) => {
      tab.title = title.slice(0, 512);
      if (!incognito && this.preferences.keepHistory) {
        const item = this.library.history.find(item => item.url === tab.url);
        if (item && tab.title) item.title = tab.title;
      }
      change();
    });
    contents.on('page-favicon-updated', async (_event, icons) => {
      const current = Symbol();
      tab.iconRequest = current;
      const image = await readFavicon(contents.session, icons);
      if (tab.iconRequest === current && this.tabs.includes(tab)) {
        tab.icon = image;
        change();
      }
    });
    contents.on('did-start-loading', () => {
      tab.loading = true;
      tab.error = '';
      if (tab === this.active) this.layout();
      change();
    });
    contents.on('did-stop-loading', () => {
      tab.loading = false;
      change();
      if (tab === this.active) this.captureAmbient();
    });
    contents.on('did-fail-load', (_event, code, description, _url, main) => {
      if (!main || code === -3) return;
      tab.error = description;
      if (this.pair?.includes(tab)) this.setPair(null);
      if (tab === this.active) this.layout();
      change();
    });
    contents.on('render-process-gone', () => {
      tab.error = 'Процесс страницы завершился';
      if (this.pair?.includes(tab)) this.setPair(null);
      if (tab === this.active) this.layout();
      change();
    });
    contents.on('focus', () => {
      if (!this.overlay) this.activatePane(tab, false);
    });
    contents.on('before-input-event', (event, input) => {
      if (tab === this.active) this.shortcut(event, input);
    });
    contents.on('found-in-page', (_event, result) => {
      if (this.findTab === tab && result.requestId === this.findRequest) {
        this.send(this.location, { type: 'matches', count: result.matches, current: result.activeMatchOrdinal });
      }
    });
    contents.on('context-menu', (_event, params) => {
      this.activatePane(tab, false);
      if (tab !== this.active) return;
      this.openOverlay('menu', {
        tabId: tab.id, params,
        x: this.frame.x + params.x, y: this.frame.y + params.y,
        groups: pageMenu(params, contents.navigationHistory, tab.private)
      });
    });

    if (select) this.selectTab(tab);
    this.navigate(tab, url);
    change();
    return tab;
  }

  navigate(tab, url) {
    if (!tab || !webUrl(url)) return;
    tab.url = url;
    tab.title = '';
    tab.icon = '';
    tab.iconRequest = null;
    tab.error = '';
    tab.contents.loadURL(url).catch(() => {});
    this.update();
    this.scheduleSave();
  }

  setPair(pair) {
    const old = this.pair;
    if (old) for (const tab of old) {
      if (tab !== this.active) this.win.contentView.removeChildView(tab.view);
    }
    this.pair = pair;
    if (pair) {
      const other = pair.find(tab => tab !== this.active);
      this.win.contentView.addChildView(other.view, 0);
    }
    this.layout();
    this.update();
    this.scheduleSave();
  }

  activatePane(tab, focus = true) {
    if (!this.pair?.includes(tab) || this.active === tab || this.closed) return;
    this.stopFind(this.active);
    this.stopFrames();
    this.active = tab;
    this.layout();
    if (focus) this.focusPage();
    if (this.overlay) this.startFrames();
    this.captureAmbient();
    this.update();
    this.scheduleSave();
  }

  pairWith(tab) {
    if (!this.active || !tab || this.active === tab || this.active.error || tab.error ||
        tab.private !== this.active.private) return;
    this.setPair([this.active, tab]);
    this.closeOverlay();
  }

  zoomFor(tab) {
    return (!tab.private && this.siteZoom.get(new URL(tab.url).hostname)) || this.preferences.zoom;
  }

  selectTab(tab) {
    if (!tab || tab === this.active) return;
    if (this.pair?.includes(tab)) return this.activatePane(tab);
    if (this.pair) this.setPair(null);
    this.stopFrames();
    if (this.active) this.win.contentView.removeChildView(this.active.view);
    this.stopFind(this.active);
    this.active = tab;
    if (this.overlay) this.startFrames();
    this.lastAmbient = '';
    this.lastAmbientTime = undefined;
    this.lastBackdrop = null;
    this.send(this.chrome, { type: 'ambient', image: '' });
    this.win.contentView.addChildView(tab.view);
    this.win.contentView.addChildView(this.bar);
    this.win.contentView.addChildView(this.layer);
    this.layout();
    this.focusPage();
    this.captureAmbient();
    this.update();
    this.scheduleSave();
  }

  closeTab(tab, showSearch = true) {
    const index = this.tabs.indexOf(tab);
    if (index < 0) return;
    if (this.pair?.includes(tab)) {
      if (tab === this.active) this.activatePane(this.pair.find(other => other !== tab));
      this.setPair(null);
    }
    this.stopFind(tab);
    if (!tab.private) this.library.remember('recent', tab);
    if (tab === this.active) {
      this.stopFrames();
      this.win.contentView.removeChildView(tab.view);
      this.active = null;
    }
    this.tabs.splice(index, 1);
    tab.contents.close();
    if (tab.private && !this.tabs.some(other => other.private)) {
      const session = this.privateSession;
      this.privateSession = null;
      this.downloads = this.downloads.filter(item => !item.private || item.download);
      session.clearStorageData().catch(() => {});
    }
    if (!this.active) {
      const next = this.tabs[index] || this.tabs.at(-1);
      if (next) this.selectTab(next);
      else {
        this.layout();
        this.lastBackdrop = null;
        this.send(this.chrome, { type: 'ambient', image: '' });
        if (showSearch && this.preferences.autoSearch) this.openOverlay('search');
      }
    }
    this.update();
    this.scheduleSave();
  }

  sortPinned() {
    this.tabs.sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned));
    this.update();
    this.scheduleSave();
  }

  reorder(tab, target, after) {
    if (!tab || !target || !!tab.pinned !== !!target.pinned || tab === target) return;
    this.tabs.splice(this.tabs.indexOf(tab), 1);
    this.tabs.splice(this.tabs.indexOf(target) + Number(after), 0, tab);
    this.update();
    this.scheduleSave();
  }

  stopFind(tab) {
    if (!tab || this.findTab !== tab) return;
    this.findTab = null;
    this.findRequest = null;
    if (!tab.contents.isDestroyed()) tab.contents.stopFindInPage('clearSelection');
    this.send(this.location, { type: 'find-end' });
  }

  focusPage() {
    if (!this.overlay && this.armed && !this.closed) {
      if (this.active && !this.active.error) this.active.contents.focus();
      else this.chrome.focus();
    }
  }

  openOverlay(kind, details = {}) {
    if (this.closed) return;
    this.stopFind(this.active);
    const revision = ++this.overlayRevision;
    clearTimeout(this.pendingClose);
    this.stopFrames();
    this.overlay = { kind, revision, ...details };
    this.send(this.chrome, { type: 'panel', visible: true });
    this.lastBackdrop = null;
    if (!this.active || this.active.error) this.showOverlay();
    else {
      this.captureBackdrop().finally(() => {
        if (this.overlay?.revision === revision) this.showOverlay();
      });
      // A hung or slow site must not delay the browser controls.
      setTimeout(() => {
        if (this.overlay?.revision === revision && !this.overlay.visible) this.showOverlay();
      }, 110);
    }
    this.startFrames();
  }

  showOverlay() {
    if (this.overlay.visible) return;
    this.overlay.visible = true;
    this.sendOverlay();
    this.layer.setVisible(true);
    this.popup.focus();
  }

  closeOverlay() {
    if (!this.overlay) return;
    this.overlay = null;
    this.stopFrames();
    this.send(this.popup, { type: 'close' });
    this.send(this.chrome, { type: 'panel', visible: false });
    this.pendingClose = setTimeout(() => {
      if (!this.overlay) {
        this.layer.setVisible(false);
        this.focusPage();
      }
    }, 165);
  }

  validBackdrop() {
    return this.active && this.lastBackdrop?.tab === this.active ? this.lastBackdrop.image : '';
  }

  sendOverlay() {
    if (!this.overlay) return;
    const { kind, revision, x, y, groups } = this.overlay;
    this.send(this.popup, {
      type: 'overlay', home: !this.active, kind, revision, x, y, groups,
      private: !!this.overlay.private,
      draft: this.overlay.draft,
      article: this.overlay.article,
      articles: ['reader', 'books'].includes(kind) ? this.articles.map(({ url, title }) => ({ url, title })) : undefined,
      current: this.active?.id,
      timeline: this.overlay.timeline,
      note: this.overlay.note,
      notes: kind === 'notes' ? [...this.notes.values()] : undefined,
      narrow: this.win.getContentSize()[0] - this.railWidth - 12 < 630,
      paired: !!this.pair,
      page: this.active ? { url: this.active.url, title: this.active.title, private: this.active.private,
        zoom: Math.round(this.active.contents.getZoomFactor() * 100) } : null,
      overview: ['overview', 'split'].includes(kind) ? this.tabs.filter(t => t.private === this.active?.private)
        .map(({ id, title, url, pinned, icon, contents }) => ({
          id, title, url, pinned, icon, muted: contents.isAudioMuted(), audible: contents.isCurrentlyAudible()
        })) : undefined,
      section: this.overlay.section,
      sets: kind === 'sets' ? this.sets : undefined,
      available: 60 - this.tabs.length,
      canSave: this.tabs.some(tab => !tab.private),
      library: ['search', 'library'].includes(kind) ? {
        bookmarks: this.library.bookmarks, history: this.overlay.private ? [] : this.library.history,
        recent: this.overlay.private ? [] : this.library.recent,
        tabs: this.tabs.filter(tab => !!tab.private === !!this.overlay.private).map(({ id, title, url }) => ({ id, title, url }))
      } : undefined,
      frame: this.frame, image: this.validBackdrop(),
      preferences: options(this.preferences),
      origin: kind === 'settings' && this.active && !this.active.private ? new URL(this.active.url).origin : '',
      downloads: kind === 'downloads' ? this.downloads.map(({ id, name, state, received, total, paused, speed, download }) =>
        ({ id, name, state, received, total, paused, speed, live: !!download })) : []
    });
  }

  stopFrames() {
    clearTimeout(this.frameTimer);
    this.stream = null;
    this.lastBackdrop = null;
  }

  startFrames() {
    const tab = this.active;
    if (!tab || tab.error) return;
    const stream = this.stream = { tab };
    const capture = async () => {
      if (this.stream !== stream || this.closed || this.win.isDestroyed()) return;
      const start = performance.now();
      const region = stream.region;
      if (region && !this.win.isMinimized()) {
        try {
          const shot = await tab.contents.capturePage(region);
          if (this.stream === stream && region === stream.region) this.acceptFrame(tab, shot, region);
        } catch {
          // A resize or navigation can invalidate the compositor surface.
        }
      }
      if (this.stream === stream && !this.closed && !this.win.isDestroyed()) {
        const moving = performance.now() < stream.motionUntil;
        const fps = this.preferences.eco ? (moving ? 30 : 5) : (moving ? 60 : 15);
        const interval = !region || this.win.isMinimized() ? 120 : 1000 / fps;
        this.frameTimer = setTimeout(capture, Math.max(1, interval - (performance.now() - start)));
      }
    };
    capture();
  }

  acceptFrame(tab, shot, region) {
    if (!this.overlay || this.closed || tab !== this.active || shot.isEmpty()) return;
    const size = shot.getSize();
    const texture = shot.resize({ width: Math.min(region ? 240 : 480, size.width), quality: 'good' });
    const image = { ...texture.getSize(), pixels: texture.toBitmap(), region };
    const previous = this.lastBackdrop?.image;
    if (region && previous?.region === region && previous.pixels.equals(image.pixels)) return;
    if (this.stream) this.stream.motionUntil = performance.now() + 400;
    this.lastBackdrop = { tab, image };
    if (this.overlay.visible) this.send(this.popup, { type: 'frame', image });
  }

  async captureBackdrop() {
    const tab = this.active;
    const revision = this.overlay?.revision;
    if (!tab || tab.error || tab.contents.isDestroyed()) return;
    try {
      const shot = await tab.contents.capturePage();
      if (revision === this.overlay?.revision && !this.validBackdrop()) this.acceptFrame(tab, shot);
    } catch {
      // The next compositor frame replaces a missed initial capture.
    }
  }

  async captureAddress() {
    if (this.closed || this.win.isDestroyed()) return;
    const start = performance.now();
    const tab = this.active;
    const frame = this.frame;
    let interval = this.preferences.eco ? 200 : 80;
    if (tab && !tab.error && !this.win.isMinimized() && this.win.isVisible()) {
      const bar = this.bar.getBounds();
      const left = bar.x - frame.x;
      const top = bar.y - frame.y;
      const margin = Math.min(32, left);
      const crop = {
        x: left - margin, y: 0,
        width: bar.width + 2 * margin, height: top + bar.height + 32
      };
      try {
        const shot = await tab.contents.capturePage(crop);
        if (!this.closed && tab === this.active && frame === this.frame && !tab.error && !shot.isEmpty()) {
          const texture = shot.resize({ width: Math.min(360, crop.width), quality: 'good' });
          const pixels = texture.toBitmap();
          const previous = this.addressSample;
          if (previous?.id !== tab.id || previous.frame !== frame || !previous.pixels.equals(pixels)) {
            this.addressSample = { id: tab.id, frame, pixels };
            this.addressMotionUntil = performance.now() + 350;
            this.send(this.location, {
              type: 'address-frame', active: tab.id,
              image: { ...texture.getSize(), pixels, region: { ...crop, x: -margin, y: -top } }
            });
          }
          if (performance.now() < this.addressMotionUntil) interval = 1000 / (this.preferences.eco ? 30 : 60);
        }
      } catch {
        // A tab can be closed while Chromium is reading the strip.
      }
    } else {
      this.addressSample = null;
    }
    if (!this.closed) {
      this.addressTimer = setTimeout(() => this.captureAddress(), Math.max(1, interval - (performance.now() - start)));
    }
  }

  async captureAmbient() {
    const tab = this.active;
    if (this.closed || this.win.isDestroyed() || !this.preferences.adaptive || this.win.isMinimized() || this.ambientBusy || !tab || tab.error || tab.contents.isDestroyed()) return;
    if (this.preferences.eco && performance.now() - this.lastAmbientTime < 1500) return;
    this.lastAmbientTime = performance.now();
    this.ambientBusy = true;
    try {
      const shot = await tab.contents.capturePage();
      if (shot.isEmpty() || tab !== this.active || this.closed) return;
      const image = 'data:image/jpeg;base64,' + shot.resize({ width: 96 }).toJPEG(65).toString('base64');
      if (image !== this.lastAmbient) {
        this.lastAmbient = image;
        this.send(this.chrome, { type: 'ambient', image });
      }
    } catch {
      // A newly switched or closed tab may have no composited frame.
    } finally {
      this.ambientBusy = false;
    }
  }

  scheduleSave() {
    if (this.closed) return;
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.save(), 250);
  }

  save() {
    const { restore } = this.preferences;
    const { width, height } = this.win.getNormalBounds();
    const regular = this.tabs.filter(tab => !tab.private);
    const contents = {
      ...options(this.preferences),
      width, height, maximized: this.win.isMaximized(),
      pair: restore && this.pair && !this.active.private ? this.pair.map(tab => regular.indexOf(tab)) : null,
      notes: [...this.notes.values()],
      siteZoom: [...this.siteZoom],
      articles: this.articles,
      sets: this.sets,
      library: this.library,
      active: restore && !this.active?.private ? this.active?.url : null,
      activeIndex: restore ? regular.indexOf(this.active) : -1,
      tabs: restore ? regular.map(({ url, pinned }) => ({ url, pinned })) : []
    };
    try {
      fs.writeFileSync(this.profileFile + '.tmp', JSON.stringify(contents, null, 2), { mode: 0o600 });
      fs.renameSync(this.profileFile + '.tmp', this.profileFile);
    } catch (error) {
      console.error('Unable to save Afari state:', error.message);
    }
  }

  downloadUpdate() {
    this.send(this.chrome, { type: 'transfers', count: this.downloads.filter(item => item.download).length });
    if (this.overlay?.kind === 'downloads') this.sendOverlay();
  }

  trackDownload(download, incognito = false) {
    if (!this.preferences.askDownload && !smoke) {
      const filename = path.basename(download.getFilename());
      const target = path.join(app.getPath('downloads'), filename);
      if (filename && !fs.existsSync(target) && !this.downloads.some(entry => entry.name === filename)) {
        download.setSavePath(target);
      }
    }
    const record = {
      private: incognito, id: ++this.serial, name: download.getFilename(), state: 'progressing',
      received: 0, total: download.getTotalBytes(), download, path: ''
    };
    const downloadSession = this.privateSession;
    this.downloads.unshift(record);
    this.downloadUpdate();
    download.on('updated', (_event, state) => {
      record.state = state;
      record.received = download.getReceivedBytes();
      record.total = download.getTotalBytes();
      record.speed = download.getCurrentBytesPerSecond();
      record.paused = download.isPaused();
      this.downloadUpdate();
    });
    download.once('done', (_event, state) => {
      record.state = state;
      record.received = download.getReceivedBytes();
      record.paused = false;
      record.path = state === 'completed' ? download.getSavePath() : '';
      record.download = null;
      if (incognito && !this.tabs.some(tab => tab.contents.session === downloadSession)) {
        this.downloads = this.downloads.filter(item => item !== record);
      }
      this.downloadUpdate();
    });
  }

  toggleRail() {
    this.preferences.compact = !this.preferences.compact;
    this.update();
    this.scheduleSave();
    clearTimeout(this.railTimer);
    this.railTimer = setTimeout(() => {
      this.railWidth = this.preferences.compact ? 66 : this.preferences.rail;
      this.layout();
    }, this.preferences.motion ? 200 : 0);
  }

  shortcut(event, input) {
    if (input.type !== 'keyDown') return;
    const key = /^Key[A-Z]$/.test(input.code) ? input.code.slice(3).toLowerCase() : input.key.toLowerCase();
    let action;
    if (this.overlay?.kind === 'notes' && input.control && key === 's') {
      event.preventDefault();
      this.send(this.popup, { type: 'save-note' });
      return;
    }
    if (key === 'f11') action = 'fullscreen';
    else if (key === 'escape' && !this.overlay && !this.findTab && this.win.isFullScreen()) action = 'fullscreen';
    else if (this.findTab && key === 'escape') action = 'find-end';
    else if (this.overlay && key === 'escape') action = 'dismiss';
    else if (input.control && !input.alt) {
      action = {
        t: input.shift ? 'reopen' : 'new', d: 'bookmark', h: 'history', f: 'find',
        o: input.shift ? 'notes' : undefined,
        s: input.shift ? 'split' : 'page-tools',
        n: input.shift ? 'private' : undefined, k: 'sets', b: 'bookmarks', a: input.shift ? 'overview' : undefined, p: input.shift ? 'palette' : 'print', m: 'mute', w: 'close-active', l: 'address-focus', r: 'reload', j: 'downloads',
        '=': 'zoom-in', '+': 'zoom-in', '-': 'zoom-out', '0': 'zoom-reset',
        tab: input.shift ? 'previous-tab' : 'next-tab'
      }[key];
      if (!action && /^\d$/.test(key) && key !== '0') action = 'number-tab';
    } else if (input.alt) action = { arrowleft: 'back', arrowright: 'forward' }[key];
    else if (key === 'f9') action = 'reader';
    else if (key === 'f5') action = 'reload';
    if (!action) return;
    event.preventDefault();
    this.act(action, Number(key));
  }

  act(name, payload) {
    const active = this.active;
    const tabById = id => this.tabs.find(tab => tab.id === id);
    switch (name) {
      case 'lens-region': {
        if (!this.stream || payload.revision !== this.overlay?.revision) return;
        const { x, y, width, height } = this.frame;
        const left = Math.max(0, payload.x - x - 48);
        const top = Math.max(0, payload.y - y - 48);
        const right = Math.min(width, payload.x + payload.width - x + 48);
        const bottom = Math.min(height, payload.y + payload.height - y + 48);
        this.stream.region = right > left && bottom > top
          ? { x: left, y: top, width: right - left, height: bottom - top } : null;
        break;
      }
      case 'timeline': {
        if (!active) return;
        const nav = active.contents.navigationHistory;
        const index = nav.getActiveIndex();
        const timeline = nav.getAllEntries().map(({ title, url }, i) => ({
          title, url, current: i === index, before: i < index, index: i
        })).filter(entry => webUrl(entry.url)).reverse();
        this.openOverlay('timeline', { private: active.private, tabId: active.id, timeline });
        break;
      }
      case 'jump': {
        const panel = this.overlay;
        if (!active || panel?.kind !== 'timeline' || panel.tabId !== active.id) return;
        const entry = panel.timeline.find(item => item.index === payload);
        const nav = active.contents.navigationHistory;
        if (entry && nav.getAllEntries()[payload]?.url === entry.url) {
          this.closeOverlay();
          if (nav.getActiveIndex() !== payload) nav.goToIndex(payload);
        }
        break;
      }
      case 'fullscreen':
        this.closeOverlay();
        this.win.setFullScreen(!this.win.isFullScreen());
        break;
      case 'page-tools':
        if (active) this.openOverlay(name, { private: active.private });
        break;
      case 'export-page':
        exportPage(this, payload);
        break;
      case 'notes': {
        if (active?.private) return;
        const note = active && (this.notes.get(active.url) || { url: active.url, title: active.title, text: '' });
        this.openOverlay('notes', { note });
        break;
      }
      case 'note-open': {
        if (this.overlay?.kind !== 'notes') return;
        const note = this.notes.get(payload);
        if (!note) return;
        const existing = this.tabs.find(tab => !tab.private && tab.url === note.url);
        if (existing) this.selectTab(existing);
        else if (!this.createTab(note.url)) return;
        this.closeOverlay();
        break;
      }
      case 'note-save': {
        const panel = this.overlay;
        if (panel?.kind !== 'notes' || typeof payload?.text !== 'string' || active?.private) return;
        const note = payload.url === panel.note?.url ? panel.note : this.notes.get(payload.url);
        if (!note?.url || !webUrl(note.url)) return;
        this.notes.delete(note.url);
        if (payload.text.trim()) this.notes.set(note.url, { ...note, text: payload.text.slice(0, 20000) });
        this.scheduleSave();
        this.closeOverlay();
        break;
      }
      case 'split':
        this.openOverlay('split', { private: !!active?.private });
        break;
      case 'pair-with':
        this.pairWith(tabById(payload));
        break;
      case 'pair-end':
        this.setPair(null);
        this.closeOverlay();
        break;
      case 'pair-swap':
        if (this.pair) {
          this.pair.reverse();
          this.layout();
          this.update();
          this.scheduleSave();
          this.closeOverlay();
        }
        break;
      case 'resize-pair':
        if (!this.pair || !Number.isInteger(payload) || this.overlay) return;
        this.preferences.ratio = options({ ratio: payload }).ratio;
        this.layout();
        this.scheduleSave();
        break;
      case 'pair-layout':
        if (this.overlay?.kind !== 'split') return;
        if (Number.isInteger(payload?.ratio)) this.preferences.ratio = options({ ratio: payload.ratio }).ratio;
        this.preferences.stacked = payload?.stacked === true;
        this.layout();
        this.scheduleSave();
        break;
      case 'palette':
      case 'overview':
        this.openOverlay(name, { private: !!active?.private });
        break;
      case 'organize':
        organize(this, payload?.action, payload);
        break;
      case 'bookmark-transfer':
        transferBookmarks(this, payload === 'import');
        break;
      case 'bookmark-edit':
        if (this.overlay?.kind !== 'library' || !payload) return;
        this.library.edit(payload);
        this.update();
        this.scheduleSave();
        this.sendOverlay();
        break;
      case 'reader': {
        if (!active || active.error) return;
        const revision = this.overlayRevision;
        article(active).then(item => {
          if (item && active === this.active && revision === this.overlayRevision) {
            this.openOverlay('reader', { article: item, private: active.private });
          }
        }).catch(() => {});
        break;
      }
      case 'books':
        this.openOverlay('books');
        break;
      case 'read-saved': {
        const item = this.articles.find(item => item.url === payload);
        if (item) this.openOverlay('reader', { article: item });
        break;
      }
      case 'save-text': {
        const item = this.overlay?.article;
        if (!item?.text || this.overlay.private || this.articles.length >= 30) return;
        if (!this.articles.some(page => page.url === item.url)) this.articles.unshift(item);
        this.scheduleSave();
        this.sendOverlay();
        break;
      }
      case 'forget-text':
        if (this.overlay?.kind !== 'books') return;
        this.articles = this.articles.filter(page => page.url !== payload);
        this.scheduleSave();
        this.sendOverlay();
        break;
      case 'sets':
        this.openOverlay('sets');
        break;
      case 'set-save':
      case 'set-remove':
      case 'set-open': {
        if (this.overlay?.kind !== 'sets') return;
        if (name === 'set-save') {
          const set = tabSet(payload, this.tabs);
          if (!set || this.sets.length >= 50) return;
          this.sets.unshift(set);
        } else {
          const set = this.sets[payload];
          if (!Number.isInteger(payload) || !set) return;
          if (name === 'set-open') {
            if (this.tabs.length + set.pages.length > 60) return;
            const added = set.pages.map(page => {
              const tab = this.createTab(page.url, false);
              tab.pinned = page.pinned;
              return tab;
            });
            this.sortPinned();
            this.closeOverlay();
            this.selectTab(added[0]);
            return;
          }
          this.sets.splice(payload, 1);
        }
        this.scheduleSave();
        this.sendOverlay();
        break;
      }
      case 'print':
        if (active && !active.error) {
          this.closeOverlay();
          active.contents.print({ silent: false });
        }
        break;
      case 'mute':
        if (active) {
          active.contents.setAudioMuted(!active.contents.isAudioMuted());
          this.update();
        }
        break;
      case 'find':
        if (!active || active.error) return;
        this.closeOverlay();
        clearTimeout(this.pendingClose);
        this.layer.setVisible(false);
        this.findTab = active;
        this.location.focus();
        this.send(this.location, { type: 'find' });
        break;
      case 'find-query':
        if (!active || active !== this.findTab || typeof payload?.text !== 'string') return;
        if (!payload.text) {
          active.contents.stopFindInPage('clearSelection');
          this.findRequest = null;
        } else {
          this.findRequest = active.contents.findInPage(payload.text.slice(0, 1024), {
            forward: !payload.back, findNext: !payload.repeat
          });
        }
        break;
      case 'find-end':
        this.stopFind(active);
        this.focusPage();
        break;
      case 'favorite':
        if (!active && this.library.saved(payload)) this.createTab(payload);
        break;
      case 'bookmark':
        if (!active || active.private || active.error) return;
        this.library.toggle(active);
        this.update();
        this.scheduleSave();
        if (this.overlay) this.sendOverlay();
        break;
      case 'bookmarks':
      case 'history':
      case 'recent':
        this.openOverlay('library', { section: name });
        break;
      case 'reopen': {
        const item = this.library.recent[0];
        if (item && this.createTab(item.url)) {
          this.library.recent.shift();
          this.closeOverlay();
        }
        break;
      }
      case 'library-open':
      case 'library-remove':
      case 'library-clear': {
        if (!['library', 'search'].includes(this.overlay?.kind)) return;
        const list = payload?.list;
        if (list === 'tabs' && name === 'library-open') {
          this.selectTab(tabById(payload.id));
          this.closeOverlay();
          break;
        }
        if (!['history', 'recent', 'bookmarks'].includes(list)) return;
        if (name === 'library-clear' && list !== 'bookmarks') this.library[list] = [];
        else if (name === 'library-remove') this.library.remove(list, payload.url);
        else if (name === 'library-open' && this.library[list].some(item => item.url === payload.url)) {
          if (!this.createTab(payload.url, true, !!this.overlay.private)) return;
          if (list === 'recent') this.library.remove(list, payload.url);
          this.closeOverlay();
          break;
        }
        this.update();
        this.scheduleSave();
        this.sendOverlay();
        break;
      }
      case 'private':
      case 'new':
        this.openOverlay('search', { private: name === 'private' || !!active?.private });
        break;
      case 'search-mode':
        if (this.overlay?.kind === 'search') this.openOverlay('search', { private: !this.overlay.private, draft: typeof payload === 'string' ? payload.slice(0, 8192) : '' });
        break;
      case 'dismiss':
        this.closeOverlay();
        break;
      case 'submit': {
        const url = typeof payload === 'string' && resolveInput(payload.slice(0, 8192), this.preferences.engine);
        if (!url || this.overlay?.kind !== 'search') return;
        if (this.createTab(url, true, !!this.overlay.private)) this.closeOverlay();
        break;
      }
      case 'address': {
        const url = typeof payload === 'string' && resolveInput(payload.slice(0, 8192), this.preferences.engine);
        if (!url) return;
        if (active) this.navigate(active, url);
        else this.createTab(url);
        this.focusPage();
        break;
      }
      case 'address-focus':
        this.stopFind(active);
        this.closeOverlay();
        this.layer.setVisible(false);
        this.location.focus();
        this.send(this.location, { type: 'address-focus' });
        clearTimeout(this.pendingClose);
        break;
      case 'tab':
        this.selectTab(tabById(payload));
        break;
      case 'next-tab':
      case 'previous-tab': {
        if (!this.tabs.length) return;
        const direction = name === 'next-tab' ? 1 : -1;
        const index = (this.tabs.indexOf(active) + direction + this.tabs.length) % this.tabs.length;
        this.closeOverlay();
        this.selectTab(this.tabs[index]);
        break;
      }
      case 'number-tab':
        this.closeOverlay();
        this.selectTab(payload === 9 ? this.tabs.at(-1) : this.tabs[payload - 1]);
        break;
      case 'close-active':
        this.closeOverlay();
        this.closeTab(active);
        break;
      case 'close-tab':
        this.closeTab(tabById(payload));
        break;
      case 'reorder':
        if (payload) this.reorder(tabById(payload.source), tabById(payload.target), payload.after === true);
        break;
      case 'tab-menu': {
        const tab = tabById(payload?.id);
        if (!tab) return;
        this.openOverlay('menu', {
          tabId: tab.id, x: Number(payload.x) || 0, y: Number(payload.y) || 0,
          groups: tabMenu(this.tabs.length > 1, tab.contents.isAudioMuted(), tab.pinned, tab !== active && tab.private === active?.private)
        });
        break;
      }
      case 'command':
        this.runMenu(payload);
        break;
      case 'compact':
        this.toggleRail();
        break;
      case 'back':
        active?.contents.navigationHistory.goBack();
        break;
      case 'forward':
        active?.contents.navigationHistory.goForward();
        break;
      case 'reload':
        if (active?.error) this.navigate(active, active.url);
        else active?.contents.reload();
        break;
      case 'zoom-in':
      case 'zoom-out':
      case 'zoom-reset':
        if (active) {
          const delta = name === 'zoom-in' ? 0.1 : -0.1;
          const zoom = Math.min(3, Math.max(0.5, active.contents.getZoomFactor() + delta));
          const amount = name === 'zoom-reset' ? this.preferences.zoom : Math.round(zoom * 100);
          active.contents.setZoomFactor(amount / 100);
          if (!active.private) {
            const host = new URL(active.url).hostname;
            if (name === 'zoom-reset') this.siteZoom.delete(host);
            else this.siteZoom.set(host, amount);
            this.scheduleSave();
          }
          if (this.overlay?.kind === 'page-tools') this.sendOverlay();
        }
        break;
      case 'downloads':
        this.openOverlay(name, { x: payload?.x, y: payload?.y });
        break;
      case 'settings':
        this.openOverlay(name, { section: payload === 'data' ? 'data' : undefined });
        break;
      case 'preferences': {
        if (this.overlay?.kind !== 'settings') return;
        const previous = options(this.preferences);
        const next = options(payload === null ? {} : { ...previous, ...payload });
        Object.assign(this.preferences, next);
        if (previous.zoom !== next.zoom) {
          for (const tab of this.tabs) tab.contents.setZoomFactor(this.zoomFor(tab) / 100);
        }
        if (previous.compact !== next.compact || previous.rail !== next.rail) {
          clearTimeout(this.railTimer);
          this.railWidth = next.compact ? 66 : next.rail;
          this.layout();
        }
        this.webSession.setSpellCheckerEnabled(next.spellcheck);
        if (previous.adaptive !== next.adaptive) this.captureAmbient();
        this.update();
        this.scheduleSave();
        this.send(this.popup, { type: 'preferences', preferences: next });
        break;
      }
      case 'clear-sites': {
        if (this.overlay?.kind !== 'settings') return;
        const origin = active && !active.private && new URL(active.url).origin;
        if (payload !== 'all' && (!origin || payload !== origin)) return;
        const revision = this.overlay.revision;
        const result = ok => this.send(this.popup, { type: 'sites-cleared', revision, ok, payload });
        this.webSession.clearData({
          dataTypes: ['cookies', 'localStorage', 'indexedDB', 'serviceWorkers', 'fileSystems', 'cache'],
          ...(payload === 'all' ? {} : { origins: [origin] })
        }).then(() => result(true), () => result(false));
        break;
      }
      case 'clear-cache':
        if (this.overlay?.kind === 'settings') {
          this.webSession.clearCache().then(
            () => this.send(this.popup, { type: 'cache', ok: true }),
            () => this.send(this.popup, { type: 'cache', ok: false })
          );
        }
        break;
      case 'download-clear':
        this.downloads = this.downloads.filter(item => item.download);
        this.downloadUpdate();
        break;
      case 'download-pause': {
        const entry = this.downloads.find(item => item.id === payload);
        if (!entry?.download) return;
        if (entry.download.isPaused() || entry.state === 'interrupted') entry.download.resume();
        else entry.download.pause();
        entry.paused = entry.download.isPaused();
        this.downloadUpdate();
        break;
      }
      case 'download-reveal': {
        const record = this.downloads.find(entry => entry.id === payload);
        if (record?.path) shell.showItemInFolder(record.path);
        break;
      }
      case 'download-cancel':
        this.downloads.find(entry => entry.id === payload)?.download?.cancel();
        break;
      case 'minimize':
        this.win.minimize();
        break;
      case 'maximize':
        if (this.win.isMaximized()) this.win.unmaximize();
        else this.win.maximize();
        break;
      case 'close-window':
        this.win.close();
        break;
    }
  }

  runMenu(action) {
    const current = this.overlay;
    if (current?.kind !== 'menu') return;
    if (!current.groups.flat().some(item => item.id === action && item.enabled)) return;
    const tab = this.tabs.find(tab => tab.id === current.tabId);
    if (!tab) return;
    const { contents } = tab;
    const params = current.params;
    const commands = {
      'back': () => contents.navigationHistory.goBack(),
      'forward': () => contents.navigationHistory.goForward(),
      'reload': () => contents.reload(),
      'page-tools': () => this.act('page-tools'),
      'quote': () => {
        if (tab.private) return;
        const old = this.notes.get(tab.url)?.text || '';
        const quote = params.selectionText.trim().slice(0, 10000);
        this.openOverlay('notes', { note: { url: tab.url, title: tab.title, text: old + (old ? '\n\n' : '') + quote } });
      },
      'reader': () => this.act('reader'),
      'find': () => this.act('find'),
      'print': () => this.act('print'),
      'copy-page': () => clipboard.writeText(tab.url),
      'save-page': () => contents.downloadURL(tab.url),
      'open-link': () => this.createTab(params.linkURL, !this.preferences.backgroundLinks, tab.private),
      'copy-link': () => clipboard.writeText(params.linkURL),
      'open-image': () => this.createTab(params.srcURL, true, tab.private),
      'copy-image': () => contents.copyImageAt(params.x, params.y),
      'copy-image-url': () => clipboard.writeText(params.srcURL),
      'save-image': () => { if (webUrl(params.srcURL)) contents.downloadURL(params.srcURL); },
      'search-selection': () => this.createTab(searchUrl(params.selectionText.trim().slice(0, 2048), this.preferences.engine), true, tab.private),
      'undo': () => contents.undo(),
      'cut': () => contents.cut(),
      'copy': () => contents.copy(),
      'paste': () => contents.paste(),
      'select-all': () => contents.selectAll(),
      'mute': () => {
        contents.setAudioMuted(!contents.isAudioMuted());
        this.update();
      },
      'pin': () => {
        tab.pinned = !tab.pinned;
        this.sortPinned();
      },
      'pair-with': () => this.pairWith(tab),
      'duplicate': () => this.createTab(tab.url, true, tab.private),
      'copy-tab-url': () => clipboard.writeText(tab.url),
      'move-left': () => this.reorder(tab, this.tabs[this.tabs.indexOf(tab) - 1], false),
      'move-right': () => this.reorder(tab, this.tabs[this.tabs.indexOf(tab) + 1], true),
      'close-others': () => {
        this.selectTab(tab);
        for (const other of [...this.tabs]) if (other !== tab && !other.pinned) this.closeTab(other, false);
      },
      'close-tab': () => this.closeTab(tab)
    };
    this.closeOverlay();
    commands[action]?.();
  }
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  let browser;
  app.on('second-instance', () => {
    if (browser && !browser.win.isDestroyed()) {
      if (browser.win.isMinimized()) browser.win.restore();
      browser.win.focus();
    }
  });
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(async () => {
    browser = new Browser();
    if (smoke) await require('../tests/app-smoke.cjs')(browser);
  }).catch(error => {
    console.error(error);
    app.exit(1);
  });
}
