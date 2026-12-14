import fs from 'fs';
import { execFileSync } from 'child_process';
const run = (c, ...a) => execFileSync(c, a, { stdio: 'inherit' });
const id = process.env.BUILD_ID;
if (!/^b[a-z0-9]+$/.test(id)) throw new Error('bad id');
const c = JSON.parse(fs.readFileSync(`input/${id}.json`, 'utf8'));
if (!/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/.test(c.appId)) throw new Error('bad app id');
if (!/^[0-9A-Za-z._-]{1,20}$/.test(c.vn) || !/^[1-9][0-9]{0,8}$/.test(c.vc)) throw new Error('bad version');

fs.mkdirSync('www', { recursive: true });
const cfg = { appId: c.appId, appName: c.name, webDir: 'www', zoomEnabled: !!c.zoom };
const page = t => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><body dir="rtl" style="font-family:sans-serif;text-align:center;padding:40px">${t}`;
if (c.url) {
  if (!/^https?:\/\//i.test(c.url)) throw new Error('bad url');
  fs.writeFileSync('www/index.html', page('...'));
  fs.writeFileSync('www/error.html', page('<p>اتصال برقرار نشد. اینترنت را بررسی کنید.</p><button onclick="history.back()">تلاش دوباره</button>'));
  cfg.server = { url: c.url, cleartext: true, errorPath: 'error.html', allowNavigation: [new URL(c.url).hostname] };
} else fs.copyFileSync(`input/${id}.html`, 'www/index.html');
fs.writeFileSync('capacitor.config.json', JSON.stringify(cfg));

run('npm', 'init', '-y');
run('npm', 'install', '@capacitor/core', '@capacitor/cli', '@capacitor/android');
run('npx', 'cap', 'add', 'android');
run('npx', 'cap', 'sync', 'android');

const edit = (f, fn) => fs.writeFileSync(f, fn(fs.readFileSync(f, 'utf8')));
const main = 'android/app/src/main';
edit('android/app/build.gradle', s => s.replace(/versionCode \d+/, `versionCode ${c.vc}`).replace(/versionName "[^"]*"/, `versionName "${c.vn}"`));

const P = {
  storage: ['READ_EXTERNAL_STORAGE', 'WRITE_EXTERNAL_STORAGE', 'READ_MEDIA_IMAGES', 'READ_MEDIA_VIDEO', 'READ_MEDIA_AUDIO'],
  gps: ['ACCESS_FINE_LOCATION', 'ACCESS_COARSE_LOCATION'],
  camera: ['CAMERA'],
  audio: ['RECORD_AUDIO', 'MODIFY_AUDIO_SETTINGS'],
  video: ['CAMERA', 'RECORD_AUDIO', 'MODIFY_AUDIO_SETTINGS'],
};
const perms = new Set(Object.keys(P).flatMap(k => (c.perms[k] ? P[k] : [])));
edit(`${main}/AndroidManifest.xml`, s => {
  if (!c.perms.internet && !c.url) s = s.replace(/.*android\.permission\.INTERNET.*\n/, '');
  s = s.replace('</manifest>', [...perms].map(p => `    <uses-permission android:name="android.permission.${p}" />\n`).join('') + '</manifest>');
  if (c.orient === 'portrait' || c.orient === 'landscape') s = s.replace('<activity', `<activity android:screenOrientation="${c.orient}"`);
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

fs.writeFileSync(`${main}/java/${c.appId.replaceAll('.', '/')}/MainActivity.java`, `package ${c.appId};

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.*;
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
    ${iap ? 'bridge.getWebView().addJavascriptInterface(new Pay(), "NativePay");' : ''}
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
${iap ? billing : ''}}
`);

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

if (fs.existsSync(`input/${id}-48.png`)) {
  fs.rmSync(`${main}/res/mipmap-anydpi-v26`, { recursive: true, force: true });
  for (const [d, s] of [['mdpi', 48], ['hdpi', 72], ['xhdpi', 96], ['xxhdpi', 144], ['xxxhdpi', 192]])
    for (const n of ['ic_launcher', 'ic_launcher_round', 'ic_launcher_foreground'])
      fs.copyFileSync(`input/${id}-${s}.png`, `${main}/res/mipmap-${d}/${n}.png`);
}

fs.mkdirSync('keys', { recursive: true });
if (!fs.existsSync('keys/release.keystore')) run('keytool', '-genkeypair', '-keystore', 'keys/release.keystore', '-storepass', 'html2apk', '-keypass', 'html2apk', '-alias', 'app', '-keyalg', 'RSA', '-keysize', '2048', '-validity', '10000', '-dname', 'CN=HTML2APK');
fs.appendFileSync('android/app/build.gradle', `
android {
  signingConfigs { release { storeFile file('../../keys/release.keystore'); storePassword 'html2apk'; keyAlias 'app'; keyPassword 'html2apk' } }
  buildTypes { release { signingConfig signingConfigs.release } }
}
`);
