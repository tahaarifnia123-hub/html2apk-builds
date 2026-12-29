'use strict';
const { app, BrowserWindow, Menu, shell, protocol, net, session, powerSaveBlocker } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8'));
const WWW = path.join(__dirname, 'www');
const ICON = path.join(__dirname, 'icon.png');
const remote = /^https?:\/\//i.test(cfg.url || '');
const host = remote ? new URL(cfg.url).hostname : '';
const perms = cfg.perms || {};

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }
]);

let win = null;

function internal(u) {
  try {
    const x = new URL(u);
    if (['app:', 'data:', 'blob:', 'about:'].includes(x.protocol)) return true;
    if (remote && /^https?:$/.test(x.protocol)) return x.hostname === host || x.hostname.endsWith('.' + host);
  } catch (e) {}
  return false;
}

function external(u) {
  if (cfg.links && /^https?:\/\//i.test(u)) shell.openExternal(u);
}

function errorPage() {
  const u = encodeURI(cfg.url).replace(/'/g, '%27');
  return 'data:text/html;charset=utf-8,' + encodeURIComponent(
    '<!doctype html><meta charset="utf-8"><body dir="rtl" style="font-family:Tahoma,sans-serif;text-align:center;padding:60px;background:#f4f5f8;color:#222">' +
    '<h2>اتصال برقرار نشد</h2><p>اینترنت را بررسی کنید و دوباره تلاش کنید.</p>' +
    '<button style="font:inherit;padding:10px 28px;border:0;border-radius:10px;background:#2457d8;color:#fff;cursor:pointer" onclick="location.href=\'' + u + '\'">تلاش دوباره</button>'
  );
}

function createWindow() {
  const o = {
    width: 1280,
    height: 800,
    minWidth: 360,
    minHeight: 300,
    show: false,
    title: cfg.name,
    autoHideMenuBar: true,
    fullscreen: !!cfg.full,
    backgroundColor: cfg.bg || '#ffffff',
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, devTools: false, spellcheck: false }
  };
  if (fs.existsSync(ICON)) o.icon = ICON;
  win = new BrowserWindow(o);
  const wc = win.webContents;

  win.once('ready-to-show', () => win.show());
  win.on('page-title-updated', e => e.preventDefault());
  win.on('closed', () => { win = null; });
  if (cfg.secure) win.setContentProtection(true);
  if (!cfg.zoom) wc.setVisualZoomLevelLimits(1, 1);

  wc.setWindowOpenHandler(({ url }) => {
    if (internal(url)) setImmediate(() => { if (win) win.loadURL(url); });
    else external(url);
    return { action: 'deny' };
  });
  wc.on('will-navigate', (e, url) => {
    if (!internal(url)) { e.preventDefault(); external(url); }
  });
  wc.on('before-input-event', (e, i) => {
    if (i.type === 'keyDown' && i.key === 'F11') { e.preventDefault(); win.setFullScreen(!win.isFullScreen()); }
  });
  wc.on('did-fail-load', (e, code, desc, url, isMain) => {
    if (isMain && remote && code !== -3) win.loadURL(errorPage());
  });
  wc.on('dom-ready', () => {
    let css = '';
    if (cfg.nosel) css += '*{-webkit-user-select:none!important;user-select:none!important}input,textarea,[contenteditable]{-webkit-user-select:text!important;user-select:text!important}';
    if (cfg.noscroll) css += '::-webkit-scrollbar{display:none!important}html{scrollbar-width:none!important}';
    if (css) wc.insertCSS(css).catch(() => {});
  });

  win.loadURL(remote ? cfg.url : 'app://local/index.html');
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  });
  app.whenReady().then(() => {
    if (cfg.appId) app.setAppUserModelId(cfg.appId);
    Menu.setApplicationMenu(null);

    protocol.handle('app', async req => {
      try {
        let p = decodeURIComponent(new URL(req.url).pathname);
        if (p.endsWith('/')) p += 'index.html';
        const f = path.normalize(path.join(WWW, p));
        if (f !== WWW && !f.startsWith(WWW + path.sep)) return new Response('Forbidden', { status: 403 });
        return await net.fetch(pathToFileURL(f).toString());
      } catch (e) {
        return new Response('Not found', { status: 404 });
      }
    });

    session.defaultSession.setPermissionRequestHandler((wc, perm, cb) => {
      if (perm === 'media') return cb(!!(perms.camera || perms.audio || perms.video));
      if (perm === 'geolocation') return cb(!!perms.gps);
      if (perm === 'notifications') return cb(!!perms.notify);
      cb(perm !== 'openExternal');
    });

    if (cfg.awake) powerSaveBlocker.start('prevent-display-sleep');
    createWindow();
  });
  app.on('window-all-closed', () => app.quit());
}
