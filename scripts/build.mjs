import fs from 'fs';
import crypto from 'crypto';
import { execFileSync } from 'child_process';
const run = (c, ...a) => execFileSync(c, a, { stdio: 'inherit' });
const id = process.env.BUILD_ID;
if (!/^b[a-z0-9]+$/.test(id)) throw new Error('bad id');
const c = JSON.parse(fs.readFileSync(`input/${id}.json`, 'utf8'));
if (!/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/.test(c.appId)) throw new Error('bad app id');
const JR = 'abstract assert boolean break byte case catch char class const continue default do double else enum extends final finally float for goto if implements import instanceof int interface long native new package private protected public return short static strictfp super switch synchronized this throw throws transient try void volatile while true false null'.split(' ');
if (c.appId.split('.').some(x => JR.includes(x))) throw new Error('app id contains a Java reserved word');
c.target = c.target || 'apk'; c.kt = c.kt || 'app';
c.tv = c.target === 'tv';
c.pc = c.target === 'pc';
c.ios = c.target === 'ios';
if (c.ios && c.appId.includes('_')) throw new Error('iOS bundle id cannot contain _');
if (c.tv) { c.target = 'apk'; c.orient = 'landscape'; }
for (const k of ['secure', 'nosel', 'immersive', 'dl', 'noscroll', 'lockDev', 'lockApp']) c[k] = c[k] === true;
if (c.tv || c.pc) c.lockDev = c.lockApp = false;
if (c.url) c.lockApp = false;
c.backExit = c.backExit !== false;
c.perms = c.perms || {};
const TASKS = c.ios ? 'ios' : c.pc ? 'pc' : { apk: 'assembleRelease', aab: 'bundleRelease', both: 'assembleRelease bundleRelease', debug: 'assembleDebug' }[c.target];
if (!TASKS || !['app', 'legacy'].includes(c.kt)) throw new Error('bad target');
fs.appendFileSync(process.env.GITHUB_ENV, `TASKS=${TASKS}\nTARGET=${c.target}\n`);
if (!/^[0-9A-Za-z._-]{1,20}$/.test(c.vn) || !/^[1-9][0-9]{0,8}$/.test(c.vc)) throw new Error('bad version');

fs.mkdirSync('www', { recursive: true });
const cfg = { appId: c.appId, appName: c.name, webDir: 'www', zoomEnabled: !!c.zoom };
if (/^#[0-9a-fA-F]{6}$/.test(String(c.bg || ''))) cfg.backgroundColor = c.bg;
// download the whole website (all linked pages of the same domain) into www
const siteBase = u => new URL(u).hostname.replace(/^www\./, '');
if (c.url && c.mirror) {
  if (!/^https?:\/\//i.test(c.url)) throw new Error('bad url');
  const base = siteBase(c.url);
  try {
    run('wget', '-r', '-l', '5', '-p', '-k', '-E', '--span-hosts', `--domains=${base}`, '--restrict-file-names=windows,nocontrol', '--quota=40m', '--timeout=20', '--tries=2', '-nv', '-P', 'site', c.url);
  } catch (e) { console.log('::warning::some pages could not be downloaded'); }
  const pages = [];
  const walk = d => { if (fs.existsSync(d)) for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = `${d}/${e.name}`; if (e.isDirectory()) walk(p); else if (/\.html?$/i.test(e.name)) pages.push(p); } };
  walk('site');
  if (!pages.length) throw new Error('site download failed: no pages');
  const first = new URL(c.url);
  const rank = p => [p.split('/')[1].startsWith(first.host.replace(':', '+')) ? 0 : 1, /\/index\.html?$/.test(p) ? 0 : 1, p.split('/').length];
  pages.sort((a, b) => { const x = rank(a), y = rank(b); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; });
  fs.cpSync('site', 'www', { recursive: true });
  const rel = pages[0].slice(5).split('/').map(encodeURIComponent).join('/');
  fs.writeFileSync('www/index.html', `<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=./${rel}">`);
  c.url = ''; c.mirrored = true;
}
const page = t => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><body dir="rtl" style="font-family:sans-serif;text-align:center;padding:40px">${t}`;
if (c.url) {
  if (!/^https?:\/\//i.test(c.url)) throw new Error('bad url');
  fs.writeFileSync('www/index.html', page('...'));
  fs.writeFileSync('www/error.html', page('<p>اتصال برقرار نشد. اینترنت را بررسی کنید.</p><button onclick="history.back()">تلاش دوباره</button>'));
  cfg.server = { url: c.url, cleartext: true, errorPath: 'error.html', allowNavigation: [new URL(c.url).hostname, siteBase(c.url), `*.${siteBase(c.url)}`] };
} else if (c.zip) {
//#PREP-START
  const z = `input/${id}.zip`;
  if (fs.statSync(z).size > 25 * 1024 * 1024) throw new Error('zip too large');
  fs.mkdirSync('src', { recursive: true });
  run('unzip', '-q', '-o', z, '-d', 'src');
  run('find', 'src', '-type', 'l', '-delete');
  let root = 'src';
  const ent = fs.readdirSync(root).filter(n => n !== '__MACOSX');
  if (ent.length === 1 && fs.statSync(`${root}/${ent[0]}`).isDirectory()) root = `${root}/${ent[0]}`;
  const findIdx = (d, depth) => {
    if (fs.existsSync(`${d}/index.html`)) return d;
    if (depth >= 3) return null;
    for (const n of fs.readdirSync(d)) {
      if (n === 'node_modules' || n.startsWith('.')) continue;
      if (fs.statSync(`${d}/${n}`).isDirectory()) { const r = findIdx(`${d}/${n}`, depth + 1); if (r) return r; }
    }
    return null;
  };
  let out;
  if (fs.existsSync(`${root}/package.json`)) {
    const pj = JSON.parse(fs.readFileSync(`${root}/package.json`, 'utf8'));
    if (!pj.scripts || !pj.scripts.build) throw new Error('package.json has no build script');
    run('npm', '--prefix', root, 'install', '--no-audit', '--no-fund', '--ignore-scripts');
    run('npm', '--prefix', root, 'run', 'build');
    out = ['dist', 'build', 'out'].map(n => `${root}/${n}`).find(d => fs.existsSync(`${d}/index.html`));
    if (!out) throw new Error('build output with index.html not found (dist/build/out)');
  } else {
    out = findIdx(root, 0);
    if (!out) {
      const h = fs.readdirSync(root).filter(n => /\.html?$/i.test(n));
      if (h.length !== 1) throw new Error('main HTML file not found (need index.html)');
      fs.copyFileSync(`${root}/${h[0]}`, `${root}/index.html`); out = root;
    }
  }
  fs.cpSync(out, 'www', { recursive: true, filter: p => !/(^|\/)(node_modules|\.git)(\/|$)/.test(p) });
//#PREP-END
  const idx = fs.readFileSync('www/index.html', 'utf8');
  for (const m of idx.matchAll(/(?:src|href)=["']([^"':#?]+)/g)) {
    const f = m[1].replace(/^\//, '');
    if (f && !fs.existsSync(`www/${f}`)) console.log(`::warning::missing file referenced in index.html: ${f}`);
  }
} else if (!c.mirrored) fs.copyFileSync(`input/${id}.html`, 'www/index.html');
fs.writeFileSync('capacitor.config.json', JSON.stringify(cfg));

if (c.pc) {
  const d = 'pcapp';
  fs.mkdirSync(d, { recursive: true });
  fs.cpSync('www', `${d}/www`, { recursive: true });
  fs.copyFileSync('scripts/pc-main.js', `${d}/main.js`);
  const hasIcon = fs.existsSync(`input/${id}-256.png`);
  if (hasIcon) fs.copyFileSync(`input/${id}-256.png`, `${d}/icon.png`);
  const safe = String(c.name).replace(/[^A-Za-z0-9 ._-]/g, '').trim() || c.appId.split('.').pop();
  const vm = String(c.vn).match(/^(\d+)(?:\.(\d+))?(?:\.(\d+))?/);
  const ver = vm ? `${+vm[1]}.${+(vm[2] || 0)}.${+(vm[3] || 0)}` : `0.0.${c.vc}`;
  fs.writeFileSync(`${d}/config.json`, JSON.stringify({
    appId: c.appId, name: c.name, url: c.url || '', full: !!(c.full || c.immersive), zoom: !!c.zoom, links: !!c.links,
    secure: c.secure, nosel: c.nosel, noscroll: c.noscroll, awake: !!c.awake,
    bg: /^#[0-9a-fA-F]{6}$/.test(String(c.bg || '')) ? c.bg : '', perms: c.perms
  }));
  const win = { target: [{ target: 'portable', arch: ['x64'] }], signingHashAlgorithms: ['sha256'] };
  if (hasIcon) win.icon = 'icon.png';
  fs.writeFileSync(`${d}/package.json`, JSON.stringify({
    name: 'app-' + id, version: ver, description: safe, author: 'HTML to APK', main: 'main.js',
    devDependencies: { electron: '^33.0.0', 'electron-builder': '^25.1.8' },
    build: {
      appId: c.appId, productName: safe, asar: false, compression: 'maximum', electronLanguages: ['en-US', 'fa'],
      directories: { output: 'dist' }, files: ['main.js', 'config.json', 'icon.png', 'www/**/*'],
      win, portable: { artifactName: 'app.exe' }
    }
  }, null, 2));
  process.exit(0);
}

if (c.ios) {
  run('npm', 'init', '-y');
  run('npm', 'install', '@capacitor/core@8', '@capacitor/cli@8', '@capacitor/ios@8');
  run('npx', 'cap', 'add', 'ios');
  run('npx', 'cap', 'sync', 'ios');
  const dir = 'ios/App/App', plist = `${dir}/Info.plist`;
  const set = (k, type, v) => run('plutil', '-replace', k, `-${type}`, v, plist);
  const nums = String(c.vn).match(/\d+(\.\d+){0,2}/);
  set('CFBundleDisplayName', 'string', String(c.name));
  set('CFBundleShortVersionString', 'string', nums ? nums[0] : '1.0');
  set('CFBundleVersion', 'string', String(c.vc));
  set('NSAppTransportSecurity', 'json', JSON.stringify({ NSAllowsArbitraryLoads: true }));
  const p = c.perms;
  if (p.camera || p.video) set('NSCameraUsageDescription', 'string', 'برای استفاده از دوربین');
  if (p.audio || p.video) set('NSMicrophoneUsageDescription', 'string', 'برای ضبط صدا');
  if (p.gps) set('NSLocationWhenInUseUsageDescription', 'string', 'برای دریافت موقعیت');
  if (p.storage) set('NSPhotoLibraryUsageDescription', 'string', 'برای انتخاب عکس و فیلم');
  if (c.orient === 'portrait' || c.orient === 'landscape') {
    const o = c.orient === 'portrait' ? ['UIInterfaceOrientationPortrait'] : ['UIInterfaceOrientationLandscapeLeft', 'UIInterfaceOrientationLandscapeRight'];
    set('UISupportedInterfaceOrientations', 'json', JSON.stringify(o));
    set('UISupportedInterfaceOrientations~ipad', 'json', JSON.stringify(o));
    set('UIRequiresFullScreen', 'bool', 'YES');
  }
  if (c.full || c.immersive) {
    set('UIStatusBarHidden', 'bool', 'YES');
    set('UIViewControllerBasedStatusBarAppearance', 'bool', 'NO');
  }
  if (fs.existsSync(`input/${id}-1024.png`)) fs.copyFileSync(`input/${id}-1024.png`, `${dir}/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png`);
  process.exit(0);
}

run('npm', 'init', '-y');
run('npm', 'install', '@capacitor/core@8', '@capacitor/cli@8', '@capacitor/android@8');
if (c.perms.notify) run('npm', 'install', '@capacitor/local-notifications@8');
run('npx', 'cap', 'add', 'android');
run('npx', 'cap', 'sync', 'android');

const edit = (f, fn) => fs.writeFileSync(f, fn(fs.readFileSync(f, 'utf8')));
const main = 'android/app/src/main';
let banner = false;
if (c.tv) {
  fs.mkdirSync(`${main}/res/drawable-xhdpi`, { recursive: true });
  if (fs.existsSync(`input/${id}-banner.png`)) { fs.copyFileSync(`input/${id}-banner.png`, `${main}/res/drawable-xhdpi/tv_banner.png`); banner = true; }
}
edit('android/app/build.gradle', s => s.replace(/versionCode \d+/, `versionCode ${c.vc}`).replace(/versionName "[^"]*"/, `versionName "${c.vn}"`));

const P = {
  storage: ['READ_EXTERNAL_STORAGE', 'WRITE_EXTERNAL_STORAGE', 'READ_MEDIA_IMAGES', 'READ_MEDIA_VIDEO', 'READ_MEDIA_AUDIO'],
  gps: ['ACCESS_FINE_LOCATION', 'ACCESS_COARSE_LOCATION'],
  camera: ['CAMERA'],
  audio: ['RECORD_AUDIO', 'MODIFY_AUDIO_SETTINGS'],
  video: ['CAMERA', 'RECORD_AUDIO', 'MODIFY_AUDIO_SETTINGS'],
  notify: ['POST_NOTIFICATIONS'],
};
const perms = new Set(Object.keys(P).flatMap(k => (c.perms[k] ? P[k] : [])));
edit(`${main}/AndroidManifest.xml`, s => {
  if (!c.perms.internet && !c.url) s = s.replace(/.*android\.permission\.INTERNET.*\n/, '');
  s = s.replace('</manifest>', [...perms].map(p => `    <uses-permission android:name="android.permission.${p}" />\n`).join('') + '</manifest>');
  if (c.orient === 'portrait' || c.orient === 'landscape') s = s.replace('<activity', `<activity android:screenOrientation="${c.orient}"`);
  if (c.tv) {
    s = s.replace(/<category android:name="android\.intent\.category\.LAUNCHER"\s*\/>/, m => m + '\n                <category android:name="android.intent.category.LEANBACK_LAUNCHER" />');
    if (banner) s = s.replace('<application', '<application android:banner="@drawable/tv_banner"');
    const tf = ['android.software.leanback', 'android.hardware.touchscreen', 'android.hardware.camera', 'android.hardware.camera.autofocus', 'android.hardware.microphone', 'android.hardware.location', 'android.hardware.location.gps'];
    s = s.replace('</manifest>', tf.map(f => `    <uses-feature android:name="${f}" android:required="false" />\n`).join('') + '</manifest>');
  }
  return s;
});
if (c.full) edit(`${main}/res/values/styles.xml`, s => s.replaceAll('<item name="windowNoTitle">true</item>', '$&<item name="android:windowFullscreen">true</item>'));
const host = c.url ? new URL(c.url).hostname.replace(/^www\./, '') : 'localhost';
const iap = c.iap && !c.url;
if (iap && !/^[A-Za-z0-9+\/=]+$/.test(c.rsa)) throw new Error('bad rsa');

const billing = `
  private IabHelper helper;
  private boolean setup = false, busy = false;

  private void done(int id, boolean ok, String msg) {
    busy = false;
    runOnUiThread(() -> bridge.getWebView().evaluateJavascript(
      "window.__pay(" + id + "," + ok + "," + JSONObject.quote(String.valueOf(msg)) + ")", null));
  }

  private void start(int id, String sku, boolean buy, boolean consume) {
    runOnUiThread(() -> {
      if (busy) { bridge.getWebView().evaluateJavascript("window.__pay(" + id + ",false,'busy')", null); return; }
      busy = true;
      try {
        if (setup) { query(id, sku, buy, consume); return; }
        helper = new IabHelper(this, ${JSON.stringify(c.rsa)});
        helper.startSetup(r -> {
          if (!r.isSuccess()) { done(id, false, r.getMessage()); return; }
          setup = true;
          query(id, sku, buy, consume);
        });
      } catch (Exception e) { done(id, false, e.getMessage()); }
    });
  }

  private void query(int id, String sku, boolean buy, boolean consume) {
    try {
      helper.queryInventoryAsync(true, Arrays.asList(sku), (r, inv) -> {
        if (!r.isSuccess()) { done(id, false, r.getMessage()); return; }
        Purchase owned = inv.getPurchase(sku);
        if (!buy) { done(id, true, owned != null ? "1" : "0"); return; }
        if (owned != null) { finishBuy(id, owned, consume); return; }
        runOnUiThread(() -> {
          try {
            helper.launchPurchaseFlow(this, sku, (res, p) -> {
              if (res.isFailure() || p == null) done(id, false, res.getMessage());
              else finishBuy(id, p, consume);
            }, "");
          } catch (Exception e) { done(id, false, e.getMessage()); }
        });
      });
    } catch (Exception e) { done(id, false, e.getMessage()); }
  }

  private void finishBuy(int id, Purchase p, boolean consume) {
    if (!consume) { done(id, true, p.getToken()); return; }
    runOnUiThread(() -> {
      try {
        helper.consumeAsync(p, (x, r) -> done(id, r.isSuccess(), r.isSuccess() ? p.getToken() : r.getMessage()));
      } catch (Exception e) { done(id, false, e.getMessage()); }
    });
  }

  class Pay {
    @JavascriptInterface public void buy(int id, String sku, boolean consume) { start(id, sku, true, consume); }
    @JavascriptInterface public void has(int id, String sku) { start(id, sku, false, false); }
  }

  @Override
  public void onDestroy() {
    try { if (helper != null) helper.dispose(); } catch (Exception e) {}
    super.onDestroy();
  }
`;

const backJava = c.backExit
  ? `  private void onBackKey() { finishAffinity(); }
`
  : `  private void onBackKey() {
    try {
      bridge.getWebView().evaluateJavascript("(function(){try{if(typeof window.onAndroidBack==='function'){return window.onAndroidBack()===false?'exit':'handled'}var e=new CustomEvent('androidback',{cancelable:true});window.dispatchEvent(e);return e.defaultPrevented?'handled':'none'}catch(x){return 'none'}})()",
        v -> { if (v == null || !v.contains("handled")) finishAffinity(); });
    } catch (Exception ex) { finishAffinity(); }
  }
`;

const dlJava = `
  private java.io.OutputStream dlOut;
  private String dlName = "", dlWhere = "Downloads";

  class DL {
    @JavascriptInterface public synchronized boolean begin(String name, String mime) {
      try {
        if (dlOut != null) { try { dlOut.close(); } catch (Exception e) {} dlOut = null; }
        String n = String.valueOf(name).replace('/', '_').replace(':', '_').trim();
        if (n.isEmpty()) n = "file";
        int i = n.lastIndexOf('.');
        String mt = i > 0 ? MimeTypeMap.getSingleton().getMimeTypeFromExtension(n.substring(i + 1).toLowerCase()) : null;
        if (mt == null) mt = "application/octet-stream";
        dlWhere = "Downloads";
        if (android.os.Build.VERSION.SDK_INT >= 29) {
          android.content.ContentValues v = new android.content.ContentValues();
          v.put(android.provider.MediaStore.MediaColumns.DISPLAY_NAME, n);
          v.put(android.provider.MediaStore.MediaColumns.MIME_TYPE, mt);
          v.put(android.provider.MediaStore.MediaColumns.RELATIVE_PATH, android.os.Environment.DIRECTORY_DOWNLOADS);
          Uri u = getContentResolver().insert(android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
          dlOut = getContentResolver().openOutputStream(u);
        } else {
          try {
            java.io.File d = android.os.Environment.getExternalStoragePublicDirectory(android.os.Environment.DIRECTORY_DOWNLOADS);
            d.mkdirs();
            dlOut = new java.io.FileOutputStream(new java.io.File(d, n));
          } catch (Exception e) {
            dlOut = new java.io.FileOutputStream(new java.io.File(getExternalFilesDir(null), n));
            dlWhere = "the app folder";
          }
        }
        dlName = n;
        return dlOut != null;
      } catch (Exception e) { dlOut = null; return false; }
    }

    @JavascriptInterface public synchronized boolean chunk(String b64) {
      try { dlOut.write(android.util.Base64.decode(b64, android.util.Base64.DEFAULT)); return true; }
      catch (Exception e) { return false; }
    }

    @JavascriptInterface public synchronized boolean end() {
      try { if (dlOut == null) return false; dlOut.close(); dlOut = null; } catch (Exception e) { return false; }
      final String nm = dlName, wh = dlWhere;
      runOnUiThread(() -> {
        android.widget.Toast.makeText(MainActivity.this, "Saved to " + wh + ": " + nm, android.widget.Toast.LENGTH_LONG).show();
        try { bridge.getWebView().evaluateJavascript("window.onNativeSave&&window.onNativeSave(" + JSONObject.quote(nm) + ")", null); } catch (Exception e) {}
      });
      return true;
    }
  }
`;

const useLock = c.lockDev || c.lockApp;
const lockInit = (c.lockDev ? 'bridge.getWebView().setVisibility(android.view.View.INVISIBLE);\n    ' : '') +
  (c.lockApp ? 'bridge.getWebView().addJavascriptInterface(new FP(), "NativeFP");' : '');
let lockJava = !useLock ? '' : `
  private boolean authing = false;

  private void prompt(int auth, androidx.biometric.BiometricPrompt.AuthenticationCallback cb) {
    androidx.biometric.BiometricPrompt.PromptInfo.Builder p = new androidx.biometric.BiometricPrompt.PromptInfo.Builder()
      .setTitle("تأیید هویت").setAllowedAuthenticators(auth);
    if ((auth & androidx.biometric.BiometricManager.Authenticators.DEVICE_CREDENTIAL) == 0) p.setNegativeButtonText("لغو");
    new androidx.biometric.BiometricPrompt(this, androidx.core.content.ContextCompat.getMainExecutor(this), cb).authenticate(p.build());
  }
`;
if (c.lockDev) lockJava += `
  private boolean locked = true;
  private long awayAt = 0;

  private void unlock() {
    authing = true;
    final int auth = androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_WEAK | androidx.biometric.BiometricManager.Authenticators.DEVICE_CREDENTIAL;
    if (androidx.biometric.BiometricManager.from(this).canAuthenticate(auth) != androidx.biometric.BiometricManager.BIOMETRIC_SUCCESS) {
      new android.app.AlertDialog.Builder(this).setCancelable(false)
        .setMessage("برای ورود، ابتدا قفل صفحه یا اثر انگشت گوشی را فعال کنید.")
        .setPositiveButton("تنظیمات", (d, w) -> { authing = false; startActivity(new Intent(android.provider.Settings.ACTION_SECURITY_SETTINGS)); })
        .setNegativeButton("خروج", (d, w) -> finishAffinity()).show();
      return;
    }
    prompt(auth, new androidx.biometric.BiometricPrompt.AuthenticationCallback() {
      @Override public void onAuthenticationSucceeded(androidx.biometric.BiometricPrompt.AuthenticationResult r) {
        authing = false; locked = false; bridge.getWebView().setVisibility(android.view.View.VISIBLE);
      }
      @Override public void onAuthenticationError(int code, CharSequence msg) {
        authing = false;
        if (code != androidx.biometric.BiometricPrompt.ERROR_CANCELED) finishAffinity();
      }
    });
  }

  @Override public void onResume() { super.onResume(); if (locked && !authing) unlock(); }

  @Override public void onStop() { super.onStop(); if (!authing && !locked) awayAt = android.os.SystemClock.elapsedRealtime(); }

  @Override public void onStart() {
    super.onStart();
    if (awayAt > 0 && android.os.SystemClock.elapsedRealtime() - awayAt > 30000) {
      locked = true; bridge.getWebView().setVisibility(android.view.View.INVISIBLE);
    }
    awayAt = 0;
  }
`;
if (c.lockApp) lockJava += `
  private void answer(int id, boolean ok) {
    authing = false;
    bridge.getWebView().evaluateJavascript("window.__fp&&window.__fp(" + id + "," + ok + ")", null);
  }

  class FP {
    @JavascriptInterface public void ask(int id) {
      runOnUiThread(() -> {
        if (authing) { bridge.getWebView().evaluateJavascript("window.__fp&&window.__fp(" + id + ",false)", null); return; }
        final int auth = androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_WEAK;
        if (androidx.biometric.BiometricManager.from(MainActivity.this).canAuthenticate(auth) != androidx.biometric.BiometricManager.BIOMETRIC_SUCCESS) {
          android.widget.Toast.makeText(MainActivity.this, "اثر انگشتی روی گوشی ثبت نشده است", android.widget.Toast.LENGTH_LONG).show();
          answer(id, false); return;
        }
        authing = true;
        prompt(auth, new androidx.biometric.BiometricPrompt.AuthenticationCallback() {
          @Override public void onAuthenticationSucceeded(androidx.biometric.BiometricPrompt.AuthenticationResult r) { answer(id, true); }
          @Override public void onAuthenticationError(int code, CharSequence msg) { answer(id, false); }
        });
      });
    }
  }
`;
if (useLock) edit('android/app/build.gradle', s => s.replace(/dependencies\s*\{/, m => m + "\n    implementation 'androidx.biometric:biometric:1.1.0'"));
if (c.lockApp) {
  const fj = `<script>(function(){
if(!window.NativeFP)return;
var n=0,w={};
window.__fp=function(i,ok){var f=w[i];delete w[i];if(f)f(ok)};
window.Finger={ask:function(){return new Promise(function(r){w[++n]=r;NativeFP.ask(n)})}};
var pass=null;
document.addEventListener('click',function(e){
  var el=e.target&&e.target.closest?e.target.closest('[data-finger]'):null;
  if(!el||pass===el)return;
  e.preventDefault();e.stopImmediatePropagation();
  window.Finger.ask().then(function(ok){if(ok){pass=el;try{el.click()}finally{pass=null}}})},true);
})();<\/script>`;
  edit('www/index.html', h => /<head[^>]*>/i.test(h) ? h.replace(/<head[^>]*>/i, m => m + fj) : fj + h);
  run('npx', 'cap', 'sync', 'android');
}

fs.writeFileSync(`${main}/java/${c.appId.replaceAll('.', '/')}/MainActivity.java`, `package ${c.appId};

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.*;
import org.json.JSONObject;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;
${iap ? `import java.util.Arrays;
import org.json.JSONObject;
import ir.myket.billingclient.IabHelper;
import ir.myket.billingclient.util.Purchase;` : ''}

public class MainActivity extends BridgeActivity {
  @Override
  public void onCreate(Bundle b) {
    super.onCreate(b);
    ${c.awake ? 'getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);' : ''}
    ${c.secure ? 'getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE);' : ''}
    ${c.nosel ? 'bridge.getWebView().setLongClickable(false); bridge.getWebView().setOnLongClickListener(v -> true); bridge.getWebView().setHapticFeedbackEnabled(false);' : ''}
    ${c.noscroll ? 'bridge.getWebView().setOverScrollMode(android.view.View.OVER_SCROLL_NEVER); bridge.getWebView().setVerticalScrollBarEnabled(false); bridge.getWebView().setHorizontalScrollBarEnabled(false);' : ''}
    ${lockInit}
    bridge.getWebView().addJavascriptInterface(new DL(), "NativeDL");
    bridge.getWebView().setDownloadListener((du, dua, dcd, dmt, dlen) -> { try { if (du.startsWith("blob:") || du.startsWith("data:")) { bridge.getWebView().evaluateJavascript("window.__saveUrl&&window.__saveUrl(" + JSONObject.quote(du) + "," + JSONObject.quote(URLUtil.guessFileName(du, dcd, dmt)) + ")", null); } ${c.dl ? 'else { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(du))); }' : ''} } catch (Exception ex) {} });
    ${c.immersive ? 'androidx.core.view.WindowInsetsControllerCompat wic = androidx.core.view.WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView()); wic.setSystemBarsBehavior(androidx.core.view.WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE); wic.hide(androidx.core.view.WindowInsetsCompat.Type.systemBars());' : ''}
    ${iap ? 'bridge.getWebView().addJavascriptInterface(new Pay(), "NativePay");' : ''}
    getOnBackPressedDispatcher().addCallback(this, new androidx.activity.OnBackPressedCallback(true) { @Override public void handleOnBackPressed() { onBackKey(); } });
    bridge.setWebViewClient(new BridgeWebViewClient(bridge) {
      @Override
      public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) {
        Uri u = req.getUrl();
        String s = String.valueOf(u.getScheme()), h = String.valueOf(u.getHost());
        if (s.equals("data") || s.equals("blob") || s.equals("about")) return false;
        boolean web = s.equals("http") || s.equals("https");
        if (web && (h.equals("${host}") || h.endsWith(".${host}"))) return false;
        if (web && !req.isForMainFrame()) return false;
        if (${!!c.links}) {
          try {
            Intent i = s.equals("intent") ? Intent.parseUri(u.toString(), Intent.URI_INTENT_SCHEME) : new Intent(Intent.ACTION_VIEW, u);
            i.addCategory(Intent.CATEGORY_BROWSABLE);
            i.setComponent(null);
            i.setSelector(null);
            startActivity(i);
          } catch (Exception e) {}
        }
        return true;
      }
    });
  }
${backJava}${lockJava}${dlJava}${iap ? billing : ''}}
`);

if (!c.url) {
  const dj = `<script>(function(){
if(!window.NativeDL)return;
var CH=786432,Q=Promise.resolve();
function fail(){if(window.onNativeSaveFail)window.onNativeSaveFail()}
function saveBlob(b,name){
  Q=Q.then(function(){return new Promise(function(res){
    var ok=false;try{ok=NativeDL.begin(String(name||'file'),b.type||'')}catch(x){}
    if(!ok){fail();res();return}
    var pos=0;
    function next(){
      if(pos>=b.size){try{NativeDL.end()}catch(x){fail()}res();return}
      var r=new FileReader();
      r.onload=function(){var d=String(r.result),i=d.indexOf(',');try{NativeDL.chunk(d.slice(i+1))}catch(x){}next()};
      r.onerror=function(){fail();res()};
      try{r.readAsDataURL(b.slice(pos,pos+CH))}catch(x){fail();res();return}pos+=CH}
    next()})}).catch(function(){})}
window.__saveBlob=saveBlob;
window.__saveUrl=function(u,name){fetch(u).then(function(r){return r.blob()}).then(function(b){saveBlob(b,name)}).catch(fail)};
function loc(h){return typeof h==='string'&&(h.indexOf('blob:')===0||h.indexOf('data:')===0)}
document.addEventListener('click',function(e){
  var a=e.target&&e.target.closest?e.target.closest('a[download]'):null;
  if(a&&loc(a.href)){e.preventDefault();window.__saveUrl(a.href,a.getAttribute('download')||'file')}},true);
var oc=HTMLAnchorElement.prototype.click;
HTMLAnchorElement.prototype.click=function(){
  if(this.hasAttribute('download')&&loc(this.href)){window.__saveUrl(this.href,this.getAttribute('download')||'file');return}
  return oc.apply(this,arguments)};
})();<\/script>`;
  edit('www/index.html', h => /<head[^>]*>/i.test(h) ? h.replace(/<head[^>]*>/i, m => m + dj) : dj + h);
  run('npx', 'cap', 'sync', 'android');
}

if (iap) {
  const [app, bind, perm] = c.store === 'myket'
    ? ['ir.mservices.market', 'ir.mservices.market.InAppBillingService.BIND', 'ir.mservices.market.BILLING']
    : ['com.farsitel.bazaar', 'ir.cafebazaar.pardakht.InAppBillingService.BIND', 'com.farsitel.bazaar.permission.PAY_THROUGH_BAZAAR'];
  fs.appendFileSync('android/app/build.gradle', `
repositories { maven { url 'https://jitpack.io' } }
android { defaultConfig { manifestPlaceholders += [marketApplicationId: '${app}', marketBindAddress: '${bind}', marketPermission: '${perm}'] } }
dependencies { implementation 'com.github.myketstore:myket-billing-client:2.3' }
`);
  const js = `<script>(()=>{let n=0;const w={};
window.__pay=(i,ok,d)=>{const p=w[i];delete w[i];if(p)ok?p[0](d):p[1](new Error(d))};
const call=(f,...a)=>new Promise((r,j)=>{const i=++n;w[i]=[r,j];NativePay[f](i,...a)});
window.Pay={buy:(s,c)=>call('buy',s,!!c),has:s=>call('has',s).then(x=>x==='1')};})();<\/script>`;
  edit('www/index.html', h => /<head[^>]*>/i.test(h) ? h.replace(/<head[^>]*>/i, m => m + js) : js + h);
  run('npx', 'cap', 'sync', 'android');
}

if (c.perms.notify && !c.url) {
  const nj = `<script>(function(){
var base=7771;
function LN(){return window.Capacitor&&Capacitor.Plugins&&Capacitor.Plugins.LocalNotifications}
function perm(){var p=LN();if(!p)return Promise.resolve(false);
  return p.checkPermissions().then(function(r){if(r.display==='granted')return true;
    return p.requestPermissions().then(function(x){return x.display==='granted'})}).catch(function(){return false})}
function num(x){x=parseInt(x,10);return isNaN(x)?base:x}
function put(o,sch){return perm().then(function(ok){if(!ok)return false;
  return LN().schedule({notifications:[{id:num(o.id),title:String(o.title||''),body:String(o.body||''),schedule:sch}]}).then(function(){return true})}).catch(function(){return false})}
function hm(s){var a=String(s||'20:00').split(':');return{hour:Math.min(23,Math.max(0,parseInt(a[0],10)||0)),minute:Math.min(59,Math.max(0,parseInt(a[1],10)||0))}}
window.Notify={
  request:perm,
  daily:function(o){var t=hm(o.time);return put(o,{on:{hour:t.hour,minute:t.minute},allowWhileIdle:true})},
  after:function(o){return put(o,{at:new Date(Date.now()+(Number(o.hours)||24)*3600000),allowWhileIdle:true})},
  cancel:function(id){var p=LN();return p?p.cancel({notifications:[{id:num(id)}]}).catch(function(){}):Promise.resolve()},
  cancelAll:function(){var p=LN();if(!p)return Promise.resolve();return p.getPending().then(function(r){return r.notifications.length?p.cancel({notifications:r.notifications}):0}).catch(function(){})}
};
function meta(n){var m=document.querySelector('meta[name="'+n+'"]');return m?m.getAttribute('content'):''}
function auto(){var ti=meta('notify-title'),bo=meta('notify-body');if(!ti&&!bo)return;
  var after=meta('notify-after');
  var o={id:base,title:ti,body:bo,time:meta('notify-time')||'20:00',hours:after};
  Notify.cancel(base).then(function(){return after?Notify.after(o):Notify.daily(o)})}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',auto);else auto();
})();<\/script>`;
  edit('www/index.html', h => /<head[^>]*>/i.test(h) ? h.replace(/<head[^>]*>/i, m => m + nj) : nj + h);
  run('npx', 'cap', 'sync', 'android');
}

if (c.tv && !c.url) {
  const tj = `<script>(function(){
var m=document.querySelector('meta[name="tv-nav"]');
if(m&&m.getAttribute('content')==='off')return;
var SEL='a[href],button,input,select,textarea,summary,[tabindex],[onclick],[role="button"]';
function ok(e){
  if(e.disabled||e.getAttribute('tabindex')==='-1')return false;
  var r=e.getBoundingClientRect();
  if(r.width<6||r.height<6)return false;
  var s=getComputedStyle(e);
  return s.visibility!=='hidden'&&s.display!=='none'&&s.pointerEvents!=='none';
}
function list(){return Array.prototype.filter.call(document.querySelectorAll(SEL),ok)}
function prep(){Array.prototype.forEach.call(document.querySelectorAll('[onclick],[role="button"]'),function(e){if(!e.hasAttribute('tabindex'))e.setAttribute('tabindex','0')})}
var st=document.createElement('style');
st.textContent=':focus{outline:3px solid #ffd54a!important;outline-offset:2px!important}';
(document.head||document.documentElement).appendChild(st);
function ctr(r){return{x:r.left+r.width/2,y:r.top+r.height/2}}
function move(k){
  var all=list(),cur=document.activeElement,i=all.indexOf(cur),best=null,bs=1e9;
  if(!all.length)return false;
  if(i<0){
    all.forEach(function(e){var r=e.getBoundingClientRect(),vis=r.bottom>0&&r.top<innerHeight&&r.right>0&&r.left<innerWidth,sc=(vis?0:1e6)+r.top*3+r.left;if(sc<bs){bs=sc;best=e}});
  }else{
    var f=ctr(cur.getBoundingClientRect());
    all.forEach(function(e){
      if(e===cur)return;
      var c=ctr(e.getBoundingClientRect()),dx=c.x-f.x,dy=c.y-f.y,p,q;
      if(k==='ArrowRight'){p=dx;q=Math.abs(dy)}
      else if(k==='ArrowLeft'){p=-dx;q=Math.abs(dy)}
      else if(k==='ArrowDown'){p=dy;q=Math.abs(dx)}
      else{p=-dy;q=Math.abs(dx)}
      if(p<=2)return;
      var sc=p+q*2.5;
      if(sc<bs){bs=sc;best=e}
    });
  }
  if(!best)return false;
  best.focus();
  if(best.scrollIntoView)best.scrollIntoView({block:'nearest',inline:'nearest'});
  return true;
}
addEventListener('keydown',function(e){
  if(e.defaultPrevented)return;
  var k=e.key,t=e.target,tag=t&&t.tagName;
  if(k==='ArrowUp'||k==='ArrowDown'||k==='ArrowLeft'||k==='ArrowRight'){
    if((tag==='INPUT'||tag==='TEXTAREA')&&(k==='ArrowLeft'||k==='ArrowRight'))return;
    if(move(k))e.preventDefault();
  }else if(k==='Enter'&&t&&t!==document.body&&tag!=='INPUT'&&tag!=='TEXTAREA'&&tag!=='BUTTON'&&tag!=='A'&&tag!=='SELECT'&&tag!=='SUMMARY'){t.click()}
},false);
var tm=0;
function later(){clearTimeout(tm);tm=setTimeout(prep,300)}
function init(){prep();try{new MutationObserver(later).observe(document.documentElement,{childList:true,subtree:true})}catch(x){}}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();<\/script>`;
  edit('www/index.html', h => /<head[^>]*>/i.test(h) ? h.replace(/<head[^>]*>/i, m => m + tj) : tj + h);
  run('npx', 'cap', 'sync', 'android');
}

if (fs.existsSync(`input/${id}-48.png`)) {
  fs.rmSync(`${main}/res/mipmap-anydpi-v26`, { recursive: true, force: true });
  for (const [d, s] of [['mdpi', 48], ['hdpi', 72], ['xhdpi', 96], ['xxhdpi', 144], ['xxxhdpi', 192]])
    for (const n of ['ic_launcher', 'ic_launcher_round', 'ic_launcher_foreground'])
      fs.copyFileSync(`input/${id}-${s}.png`, `${main}/res/mipmap-${d}/${n}.png`);
}

fs.mkdirSync('keys', { recursive: true });
let ks = 'keys/release.keystore', pw = 'html2apk';
const mk = (f, w, dn) => run('keytool', '-genkeypair', '-keystore', f, '-storepass', w, '-keypass', w, '-alias', 'app', '-keyalg', 'RSA', '-keysize', '2048', '-validity', '10000', '-dname', dn);
let found = null;
if (/^[0-9A-F]{64}$/.test(String(c.sig || ''))) {
  for (const n of fs.existsSync('keys') ? fs.readdirSync('keys').filter(x => x.endsWith('.keystore')) : []) {
    const f = `keys/${n}`, pf = `keys/${n.replace(/\.keystore$/, '')}.pass`;
    const p = n === 'release.keystore' ? 'html2apk' : (fs.existsSync(pf) ? fs.readFileSync(pf, 'utf8').trim() : '');
    if (!p) continue;
    try {
      const o = execFileSync('keytool', ['-list', '-v', '-keystore', f, '-storepass', p], { stdio: ['ignore', 'pipe', 'ignore'] }).toString();
      const m = o.match(/SHA256:\s*([0-9A-Fa-f:]+)/);
      if (m && m[1].replace(/:/g, '').toUpperCase() === c.sig) { found = { ks: f, pw: p }; break; }
    } catch (e) {}
  }
  if (!found) throw new Error('the update file signature does not match any key stored in this build space');
  console.log('using the key of the update file: ' + found.ks);
}
if (found) { ks = found.ks; pw = found.pw; }
else if (c.kt === 'legacy') { if (!fs.existsSync(ks)) mk(ks, pw, 'CN=HTML2APK'); }
else {
  ks = `keys/${c.appId}.keystore`; const pf = `keys/${c.appId}.pass`;
  if (fs.existsSync(ks)) { if (!fs.existsSync(pf)) throw new Error('key password file missing'); pw = fs.readFileSync(pf, 'utf8').trim(); }
  else { pw = crypto.randomBytes(18).toString('hex'); fs.writeFileSync(pf, pw); mk(ks, pw, `CN=${c.appId}`); }
}
fs.appendFileSync('android/app/build.gradle', `
android {
  signingConfigs { release { storeFile file('../../${ks}'); storePassword '${pw}'; keyAlias 'app'; keyPassword '${pw}' } }
  buildTypes { release { signingConfig signingConfigs.release } }
}
`);
