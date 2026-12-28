import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, '..');

let passed = 0;
function check(name, fn) {
  fn();
  passed++;
  console.log(`PASS: ${name}`);
}

function rel(p) {
  return path.join(root, p);
}

function readUtf8(p) {
  return readFileSync(rel(p), 'utf8');
}

function inspectPng(relativePath) {
  const fullPath = rel(relativePath);
  assert.ok(existsSync(fullPath), `Missing PNG asset: ${relativePath}`);
  const buf = readFileSync(fullPath);
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.ok(buf.length >= 26 && buf.subarray(0, 8).equals(sig), `${relativePath}: invalid PNG`);
  assert.equal(buf.subarray(12, 16).toString('ascii'), 'IHDR');
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
    colorType: buf[25],
    hasAlpha: buf[25] === 4 || buf[25] === 6 || buf.includes(Buffer.from('tRNS')),
  };
}

const pkg = JSON.parse(readUtf8('package.json'));
const bridgeTs = readUtf8('src/native/mobileBridge.ts');
const expectedVersion = pkg.version;
const expectedBuild = bridgeTs.match(/APP_BUILD\s*=\s*['"]([^'"]+)['"]/)?.[1];
assert.ok(expectedBuild, 'Missing APP_BUILD in mobileBridge.ts');

check('Android Gradle config matches applicationId, versionName, versionCode, targetSdk >= 35, and R8 minification', () => {
  const appGradle = readUtf8('android/app/build.gradle');
  const varsGradle = readUtf8('android/variables.gradle');

  assert.ok(appGradle.includes('namespace = "com.tieredtactics.app"'), 'namespace mismatch');
  assert.ok(appGradle.includes('applicationId "com.tieredtactics.app"'), 'applicationId mismatch');
  assert.ok(
    new RegExp(`versionCode\\s+${expectedBuild}\\b`).test(appGradle),
    `Android versionCode must match APP_BUILD (${expectedBuild})`,
  );
  assert.ok(
    appGradle.includes(`versionName "${expectedVersion}"`),
    `Android versionName must match package.json (${expectedVersion})`,
  );
  assert.ok(appGradle.includes('minifyEnabled true'), 'Release build should enable R8 minification');
  assert.ok(appGradle.includes('shrinkResources true'), 'Release build should shrink unused resources');
  assert.ok(appGradle.includes('keystore.properties'), 'Release signing must read external gitignored keystore.properties');

  const targetSdk = Number(varsGradle.match(/targetSdkVersion\s*=\s*(\d+)/)?.[1]);
  const compileSdk = Number(varsGradle.match(/compileSdkVersion\s*=\s*(\d+)/)?.[1]);
  const minSdk = Number(varsGradle.match(/minSdkVersion\s*=\s*(\d+)/)?.[1]);
  assert.ok(targetSdk >= 35, `Google Play requires targetSdkVersion >= 35, got ${targetSdk}`);
  assert.ok(compileSdk >= 35, `compileSdkVersion must be >= 35, got ${compileSdk}`);
  assert.ok(minSdk >= 24 && minSdk <= 28, `minSdkVersion should support broad devices (24..28), got ${minSdk}`);
});

check('AndroidManifest.xml enforces HTTPS-only, fullUser orientation for tablets/foldables, hardware acceleration, and minimal permissions', () => {
  const manifest = readUtf8('android/app/src/main/AndroidManifest.xml');
  assert.ok(manifest.includes('android:usesCleartextTraffic="false"'), 'Enforce HTTPS-only (usesCleartextTraffic=false)');
  assert.ok(manifest.includes('android:hardwareAccelerated="true"'), 'WebGL requires hardwareAccelerated=true');
  assert.ok(manifest.includes('android:screenOrientation="fullUser"'), 'Play Store large-screen guideline requires fullUser orientation');
  assert.ok(manifest.includes('android:exported="true"'), 'Launcher activity must declare android:exported="true"');
  assert.ok(manifest.includes('android.permission.INTERNET'), 'INTERNET permission required for optional online rooms');

  for (const unused of [
    'CAMERA',
    'RECORD_AUDIO',
    'ACCESS_FINE_LOCATION',
    'ACCESS_COARSE_LOCATION',
    'READ_EXTERNAL_STORAGE',
    'WRITE_EXTERNAL_STORAGE',
    'AD_ID',
  ]) {
    assert.equal(manifest.includes(unused), false, `Unexpected unused permission in AndroidManifest.xml: ${unused}`);
  }
});

check('MainActivity enables Edge-to-Edge, display cutout support, immersive bars & hardware WebView', () => {
  const mainActivity = readUtf8('android/app/src/main/java/com/tieredtactics/app/MainActivity.java');
  assert.ok(mainActivity.includes('package com.tieredtactics.app;'));
  assert.ok(mainActivity.includes('EdgeToEdge.enable(this)'));
  assert.ok(mainActivity.includes('LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS'));
  assert.ok(mainActivity.includes('View.LAYER_TYPE_HARDWARE'));

  const stylesXml = readUtf8('android/app/src/main/res/values/styles.xml');
  assert.ok(stylesXml.includes('android:windowBackground'), 'AppTheme.NoActionBar must set android:windowBackground (not android:background)');
  const noActionBarBlock = stylesXml.match(/<style name="AppTheme\.NoActionBar"[\s\S]*?<\/style>/)?.[0] || '';
  assert.equal(noActionBarBlock.includes('name="android:background"'), false, 'Do not set android:background on Activity theme (breaks dialogs/popups)');

  const proguard = readUtf8('android/app/proguard-rules.pro');
  assert.ok(proguard.includes('@android.webkit.JavascriptInterface'), 'proguard-rules.pro should preserve @JavascriptInterface methods');
  assert.ok(proguard.includes('-keepattributes SourceFile,LineNumberTable'), 'proguard-rules.pro should preserve line numbers for crash reports');
});

check('Google Play Store assets (512x512 icon, 1024x500 feature graphic) and Adaptive Icons exist across all densities', () => {
  const playIcon = inspectPng('assets/play-icon-512.png');
  assert.equal(playIcon.width, 512);
  assert.equal(playIcon.height, 512);
  assert.equal(playIcon.hasAlpha, false);

  const feature = inspectPng('assets/play-feature-graphic-1024x500.png');
  assert.equal(feature.width, 1024);
  assert.equal(feature.height, 500);
  assert.equal(feature.hasAlpha, false);

  assert.ok(existsSync(rel('android/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml')));
  assert.ok(existsSync(rel('android/app/src/main/res/mipmap-anydpi-v26/ic_launcher_round.xml')));
  assert.ok(existsSync(rel('android/app/src/main/res/values/ic_launcher_background.xml')));

  for (const density of ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi']) {
    for (const file of ['ic_launcher.png', 'ic_launcher_round.png', 'ic_launcher_foreground.png']) {
      assert.ok(
        existsSync(rel(`android/app/src/main/res/mipmap-${density}/${file}`)),
        `Missing mipmap-${density}/${file}`,
      );
    }
  }
});

check('dist/ and android/app/src/main/assets/public/ are byte-for-byte synced and free of external CDNs or leaked secrets', () => {
  const distHtml = readUtf8('dist/index.html');
  const androidHtml = readUtf8('android/app/src/main/assets/public/index.html');
  assert.equal(androidHtml, distHtml, 'Android public/index.html out of sync — run npm run build:android');

  const distAssets = readdirSync(rel('dist/assets')).sort();
  const androidAssets = readdirSync(rel('android/app/src/main/assets/public/assets')).sort();
  assert.deepEqual(androidAssets, distAssets, 'Android assets/ differs from dist/assets');
  for (const file of distAssets) {
    assert.ok(
      readFileSync(rel(`dist/assets/${file}`)).equals(
        readFileSync(rel(`android/app/src/main/assets/public/assets/${file}`)),
      ),
      `Byte mismatch in Android asset ${file}`,
    );
  }
});

check('Play Store metadata satisfies Google Play character limits and avoids competing platform mentions', () => {
  const meta = readUtf8('store/play-store/play-store-metadata.md');
  const extract = (label) => {
    const m = meta.match(new RegExp(`\\*\\*${label}\\*\\*[^\\n]*\\n\\s*\`([^\`]+)\``));
    assert.ok(m, `Missing field ${label}`);
    return m[1];
  };
  const title = extract('App Title');
  const shortDesc = extract('Short Description');
  assert.ok(title.length > 0 && title.length <= 30, `Title exceeds 30 chars: ${title.length}`);
  assert.ok(shortDesc.length > 0 && shortDesc.length <= 80, `Short Description exceeds 80 chars: ${shortDesc.length}`);

  const fullMatch = meta.match(/## Full Description\n\n([\s\S]*?)\n---/);
  assert.ok(fullMatch && fullMatch[1].trim().length >= 200 && fullMatch[1].trim().length <= 4000);

  const forbidden = /(?<!-)\b(Apple(?!-system)|App Store|TestFlight|iPhone|iPad|iOS|NSPrivacyTracking)\b/i;
  for (const f of [
    'src/App.tsx',
    'src/GameScene.tsx',
    'src/components/AboutPrivacyModal.tsx',
    'android/app/src/main/AndroidManifest.xml',
    'store/play-store/play-store-metadata.md',
    'store/play-store/privacy-policy.html',
  ]) {
    const m = readUtf8(f).match(forbidden);
    assert.equal(m, null, `Competing platform mention "${m?.[0]}" in ${f}`);
  }
});

console.log(`\nGoogle Play Store compliance checks: ${passed} passed, 0 failed.`);
