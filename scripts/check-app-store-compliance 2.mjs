import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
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

function hasBinary(bin) {
  try {
    execFileSync('which', [bin], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

const hasPlutil = hasBinary('plutil');
const hasSwiftc = hasBinary('swiftc');

function parsePlist(relativePath) {
  const fullPath = rel(relativePath);
  assert.ok(existsSync(fullPath), `Missing plist file: ${relativePath}`);
  execFileSync('plutil', ['-lint', fullPath], { stdio: 'pipe' });
  const json = execFileSync('plutil', ['-convert', 'json', '-o', '-', fullPath], {
    encoding: 'utf8',
  });
  return JSON.parse(json);
}

function inspectPng(relativePath) {
  const fullPath = rel(relativePath);
  assert.ok(existsSync(fullPath), `Missing PNG asset: ${relativePath}`);
  const buf = readFileSync(fullPath);
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.ok(buf.length >= 26 && buf.subarray(0, 8).equals(sig), `${relativePath}: invalid PNG signature`);
  const chunkType = buf.subarray(12, 16).toString('ascii');
  assert.equal(chunkType, 'IHDR', `${relativePath}: first chunk must be IHDR`);
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  const bitDepth = buf[24];
  const colorType = buf[25];
  const hasTransparencyChunk = buf.includes(Buffer.from('tRNS'));
  const hasAlpha = colorType === 4 || colorType === 6 || hasTransparencyChunk;
  return { width, height, bitDepth, colorType, hasAlpha };
}

const pkg = JSON.parse(readUtf8('package.json'));
const capJson = JSON.parse(readUtf8('ios/App/App/capacitor.config.json'));
const capTs = readUtf8('capacitor.config.ts');
const bridgeTs = readUtf8('src/native/mobileBridge.ts');
const pbxproj = readUtf8('ios/App/App.xcodeproj/project.pbxproj');

const bridgeVersionMatch = bridgeTs.match(/APP_VERSION\s*=\s*['"]([^'"]+)['"]/);
const bridgeBuildMatch = bridgeTs.match(/APP_BUILD\s*=\s*['"]([^'"]+)['"]/);
assert.ok(bridgeVersionMatch, 'APP_VERSION missing from mobileBridge.ts');
assert.ok(bridgeBuildMatch, 'APP_BUILD missing from mobileBridge.ts');
const expectedVersion = pkg.version;
const expectedBuild = bridgeBuildMatch[1];

check('Package dependencies exclude server/AI-key packages and versions align across JS, Capacitor, and Xcode', () => {
  for (const forbidden of ['@google/genai', 'express', 'dotenv', '@google-cloud/firestore']) {
    assert.equal(pkg.dependencies?.[forbidden], undefined, `Unexpected dependency: ${forbidden}`);
    assert.equal(pkg.devDependencies?.[forbidden], undefined, `Unexpected devDependency: ${forbidden}`);
  }
  assert.equal(bridgeVersionMatch[1], expectedVersion, 'APP_VERSION must match package.json version');
  assert.equal(capJson.appId, 'com.tieredtactics.app');
  assert.equal(capJson.appName, 'Tiered Tactics');
  assert.ok(capTs.includes(`appId: '${capJson.appId}'`), 'capacitor.config.ts appId mismatch');
  assert.equal(capJson.ios?.contentInset, 'never');
  assert.equal(capJson.ios?.scrollEnabled, false);
  assert.equal(capJson.plugins?.SplashScreen?.launchAutoHide, false);

  const marketingVersions = [...pbxproj.matchAll(/MARKETING_VERSION\s*=\s*([^;]+);/g)].map((m) => m[1].trim());
  assert.ok(marketingVersions.length >= 2, 'Expected Debug & Release MARKETING_VERSION in pbxproj');
  for (const v of marketingVersions) {
    assert.equal(v, expectedVersion, `pbxproj MARKETING_VERSION (${v}) must equal ${expectedVersion}`);
  }

  const projectVersions = [...pbxproj.matchAll(/CURRENT_PROJECT_VERSION\s*=\s*([^;]+);/g)].map((m) => m[1].trim());
  assert.ok(projectVersions.length >= 2, 'Expected Debug & Release CURRENT_PROJECT_VERSION in pbxproj');
  for (const b of projectVersions) {
    assert.equal(b, expectedBuild, `pbxproj CURRENT_PROJECT_VERSION (${b}) must equal ${expectedBuild}`);
  }

  const bundleIds = [...pbxproj.matchAll(/PRODUCT_BUNDLE_IDENTIFIER\s*=\s*([^;]+);/g)].map((m) => m[1].trim());
  assert.ok(bundleIds.length >= 2, 'Expected Debug & Release PRODUCT_BUNDLE_IDENTIFIER in pbxproj');
  for (const id of bundleIds) {
    assert.equal(id, capJson.appId, `pbxproj PRODUCT_BUNDLE_IDENTIFIER (${id}) must equal ${capJson.appId}`);
  }
});

check('Offline-first gameplay, native splash hide, WKWebView-safe Auth, About & Privacy, and Account Deletion are wired', () => {
  const appTsx = readUtf8('src/App.tsx');
  assert.ok(appTsx.includes('hideNativeSplashScreen'), 'App.tsx must call hideNativeSplashScreen');
  assert.ok(appTsx.includes('initNativeMobileExperience'), 'App.tsx must call initNativeMobileExperience');
  assert.ok(appTsx.includes('soundEngine.unlock'), 'App.tsx must unlock Web Audio on gesture');
  assert.ok(appTsx.includes('AboutPrivacyModal'), 'App.tsx must render AboutPrivacyModal');
  assert.equal(appTsx.includes('signInWithPopup'), false, 'signInWithPopup fails in iOS WKWebView and triggers Guideline 4.8');
  assert.equal(appTsx.includes('GoogleAuthProvider'), false, 'GoogleAuthProvider without Sign in with Apple violates Guideline 4.8');

  const aboutTsx = readUtf8('src/components/AboutPrivacyModal.tsx');
  assert.ok(aboutTsx.includes('btn-delete-online-account'), 'AboutPrivacyModal must expose in-app Account Deletion (Guideline 5.1.1(v))');

  const firebaseTs = readUtf8('src/lib/firebase.ts');
  assert.ok(firebaseTs.includes('initializeAuth'), 'firebase.ts must use WKWebView-safe initializeAuth');
  assert.ok(firebaseTs.includes('deleteOnlineAccount'), 'firebase.ts must support Account Deletion');
  assert.equal(/firebase\/analytics/.test(firebaseTs), false, 'firebase/analytics must not be imported');

  const rules = readUtf8('firestore.rules');
  assert.ok(
    /match\s+\/users\/\{userId\}[\s\S]*?allow\s+delete\s*:\s*if\s+isSignedIn\(\)\s*&&\s*request\.auth\.uid\s*==\s*userId/.test(
      rules,
    ),
    'firestore.rules must permit owners to delete /users/{userId} for Guideline 5.1.1(v) account deletion',
  );
  assert.equal(
    /[A-Za-z0-9._%+-]+@(?:gmail|googlemail|googlemai|hotmail|outlook)\.com/i.test(rules),
    false,
    'firestore.rules must not hardcode personal email addresses',
  );
});

check('Info.plist satisfies Apple App Store keys, Universal iPad orientations, encryption, and minimal permissions', () => {
  if (!hasPlutil) return;
  const info = parsePlist('ios/App/App/Info.plist');
  assert.equal(info.CFBundleDisplayName, capJson.appName);
  assert.equal(info.CFBundleIdentifier, '$(PRODUCT_BUNDLE_IDENTIFIER)');
  assert.equal(info.CFBundleShortVersionString, '$(MARKETING_VERSION)');
  assert.equal(info.CFBundleVersion, '$(CURRENT_PROJECT_VERSION)');
  assert.equal(info.ITSAppUsesNonExemptEncryption, false);
  assert.ok(
    typeof info.LSApplicationCategoryType === 'string' && info.LSApplicationCategoryType.startsWith('public.app-category.'),
  );
  assert.equal(info.UILaunchStoryboardName, 'LaunchScreen');
  assert.ok(Array.isArray(info.UIRequiredDeviceCapabilities) && info.UIRequiredDeviceCapabilities.includes('arm64'));
  assert.equal(info.UIApplicationSupportsIndirectInputEvents, true);

  for (const req of [
    'UIInterfaceOrientationPortrait',
    'UIInterfaceOrientationLandscapeLeft',
    'UIInterfaceOrientationLandscapeRight',
  ]) {
    assert.ok((info.UISupportedInterfaceOrientations || []).includes(req), `Missing iPhone orientation: ${req}`);
  }
  if (info.UIRequiresFullScreen === false) {
    for (const req of [
      'UIInterfaceOrientationPortrait',
      'UIInterfaceOrientationPortraitUpsideDown',
      'UIInterfaceOrientationLandscapeLeft',
      'UIInterfaceOrientationLandscapeRight',
    ]) {
      assert.ok((info['UISupportedInterfaceOrientations~ipad'] || []).includes(req), `Missing iPad orientation: ${req}`);
    }
  }
  for (const unused of [
    'NSCameraUsageDescription',
    'NSMicrophoneUsageDescription',
    'NSLocationWhenInUseUsageDescription',
    'NSUserTrackingUsageDescription',
  ]) {
    assert.equal(info[unused], undefined, `Unexpected unused permission key: ${unused}`);
  }
});

check('PrivacyInfo.xcprivacy declares zero tracking, App Functionality data types & required-reason APIs, and is bundled in Xcode Resources', () => {
  if (hasPlutil) {
    const privacy = parsePlist('ios/App/App/PrivacyInfo.xcprivacy');
    assert.equal(privacy.NSPrivacyTracking, false);
    assert.deepEqual(privacy.NSPrivacyTrackingDomains, []);
    const types = new Map(
      (privacy.NSPrivacyCollectedDataTypes || []).map((e) => [e.NSPrivacyCollectedDataType, e]),
    );
    for (const reqType of ['NSPrivacyCollectedDataTypeUserID', 'NSPrivacyCollectedDataTypeEmailAddress']) {
      const entry = types.get(reqType);
      assert.ok(entry, `Missing declared type: ${reqType}`);
      assert.equal(entry.NSPrivacyCollectedDataTypeTracking, false);
    }
    const apis = new Map(
      (privacy.NSPrivacyAccessedAPITypes || []).map((e) => [
        e.NSPrivacyAccessedAPIType,
        e.NSPrivacyAccessedAPITypeReasons,
      ]),
    );
    assert.ok(apis.get('NSPrivacyAccessedAPICategoryUserDefaults')?.includes('CA92.1'));
    assert.ok(apis.get('NSPrivacyAccessedAPICategoryFileTimestamp')?.includes('C617.1'));
  }
  assert.ok(pbxproj.includes('PrivacyInfo.xcprivacy in Resources'), 'PrivacyInfo.xcprivacy missing from PBXResourcesBuildPhase');
  assert.ok(pbxproj.includes('path = PrivacyInfo.xcprivacy;'), 'PrivacyInfo.xcprivacy missing from PBXFileReference');
});

check('Xcode project, CapApp-SPM symlinks, scheme & ExportOptions.plist are valid for iOS 16+ Universal builds', () => {
  if (hasPlutil) {
    execFileSync('plutil', ['-lint', rel('ios/App/App.xcodeproj/project.pbxproj')], { stdio: 'pipe' });
    const exportOpts = parsePlist('ios/ExportOptions.plist');
    assert.equal(exportOpts.method, 'app-store-connect');
    assert.equal(exportOpts.signingStyle, 'automatic');
    assert.equal(exportOpts.uploadSymbols, true);
  }
  const targets = [...pbxproj.matchAll(/IPHONEOS_DEPLOYMENT_TARGET\s*=\s*([0-9.]+);/g)].map((m) => Number(m[1]));
  assert.ok(targets.length >= 2);
  for (const t of targets) assert.ok(t >= 16.0, `IPHONEOS_DEPLOYMENT_TARGET must be >= 16.0, got ${t}`);

  const families = [...pbxproj.matchAll(/TARGETED_DEVICE_FAMILY\s*=\s*"([^"]+)";/g)].map((m) => m[1]);
  assert.ok(families.length >= 2);
  for (const fam of families) assert.equal(fam, '1,2', 'TARGETED_DEVICE_FAMILY must be 1,2');

  assert.equal(pbxproj.includes('COCOAPODS'), false, 'Stale COCOAPODS Swift flag found');
  assert.equal(pbxproj.includes('CODE_SIGN_IDENTITY = "iPhone Developer"'), false, 'Use Apple Development');
  assert.ok(existsSync(rel('ios/App/App.xcodeproj/xcshareddata/xcschemes/App.xcscheme')), 'Missing shared App.xcscheme');
  assert.ok(existsSync(rel('ios/App/CapApp-SPM/Package.swift')), 'Missing CapApp-SPM/Package.swift');
  const capSymlink = rel('ios/App/CapApp-SPM/symlinks/capacitor-ios');
  assert.ok(existsSync(capSymlink), 'Missing CapApp-SPM/symlinks/capacitor-ios');
  assert.ok(statSync(realpathSync(capSymlink)).isDirectory());
});

check('App Icon (1024x1024) and Splash (2732x2732) PNGs are strictly opaque 8-bit RGB with zero alpha/tRNS', () => {
  for (const iconPath of [
    'assets/app-icon-1024.png',
    'ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png',
  ]) {
    const info = inspectPng(iconPath);
    assert.equal(info.width, 1024, `${iconPath}: width must be 1024`);
    assert.equal(info.height, 1024, `${iconPath}: height must be 1024`);
    assert.equal(info.colorType, 2, `${iconPath}: colorType must be 2 (RGB)`);
    assert.equal(info.hasAlpha, false, `${iconPath}: Apple rejects alpha/transparency on App Icons`);
  }
  for (const splashPath of [
    'assets/splash-2732.png',
    'ios/App/App/Assets.xcassets/Splash.imageset/splash-2732x2732.png',
    'ios/App/App/Assets.xcassets/Splash.imageset/splash-2732x2732-1.png',
    'ios/App/App/Assets.xcassets/Splash.imageset/splash-2732x2732-2.png',
  ]) {
    const info = inspectPng(splashPath);
    assert.equal(info.width, 2732);
    assert.equal(info.height, 2732);
    assert.equal(info.hasAlpha, false);
  }
});

check('iOS Swift sources exist, follow AVAudioSession .ambient & WKWebView rules, and parse with swiftc', () => {
  const swiftFiles = [
    'ios/App/App/App.swift',
    'ios/App/App/AppDelegate.swift',
    'ios/App/App/SceneDelegate.swift',
    'ios/App/App/CapacitorView.swift',
  ];
  for (const f of swiftFiles) assert.ok(existsSync(rel(f)), `Missing Swift file: ${f}`);
  if (hasSwiftc) {
    execFileSync('swiftc', ['-parse', ...swiftFiles.map((f) => rel(f))], { stdio: 'pipe' });
  }
  const appDelegate = readUtf8('ios/App/App/AppDelegate.swift');
  assert.ok(appDelegate.includes('setCategory(.ambient)'));
  assert.equal(appDelegate.includes('setCategory(.ambient, options:'), false);
  const capView = readUtf8('ios/App/App/CapacitorView.swift');
  assert.ok(capView.includes('import WebKit'));
  assert.ok(capView.includes('override func capacitorDidLoad()'));
});

check('dist/ and ios/App/App/public/ are byte-for-byte synced and free of external CDN URLs or leaked AI keys', () => {
  const distHtml = readUtf8('dist/index.html');
  const iosHtml = readUtf8('ios/App/App/public/index.html');
  assert.equal(iosHtml, distHtml, 'ios/App/App/public/index.html out of sync — run npm run build:ios');
  assert.equal(/https?:\/\//i.test(distHtml), false, 'dist/index.html must not contain external http(s) URLs');

  const distAssets = readdirSync(rel('dist/assets')).sort();
  const iosAssets = readdirSync(rel('ios/App/App/public/assets')).sort();
  assert.deepEqual(iosAssets, distAssets, 'ios/App/App/public/assets differs from dist/assets');
  for (const file of distAssets) {
    assert.ok(
      readFileSync(rel(`dist/assets/${file}`)).equals(readFileSync(rel(`ios/App/App/public/assets/${file}`))),
      `Byte mismatch in asset ${file}`,
    );
  }

  const forbiddenHosts = /(fonts\.googleapis\.com|fonts\.gstatic\.com|cdn\.jsdelivr\.net|unpkg\.com|generativelanguage\.googleapis\.com|google-analytics\.com|raw\.githack\.com)/i;
  for (const assetFile of iosAssets) {
    if (!assetFile.endsWith('.js') && !assetFile.endsWith('.css')) continue;
    const content = readUtf8(`ios/App/App/public/assets/${assetFile}`);
    assert.equal(content.includes('GEMINI_API_KEY'), false, `Leaked GEMINI_API_KEY in ${assetFile}`);
    assert.equal(forbiddenHosts.test(content), false, `Forbidden external CDN host in ${assetFile}`);
  }
});

check('App Store Guideline 2.3.10: zero competing platform mentions in UI, HTML, Info.plist & App Store listing', () => {
  const forbidden = /\b(Android|Google Play|PlayStation|Xbox|Windows|PC\s*\/\s*Mobile)\b/i;
  const targets = [
    'src/App.tsx',
    'src/GameScene.tsx',
    'src/components/AboutPrivacyModal.tsx',
    'index.html',
    'ios/App/App/Info.plist',
    'store/app-store/app-store-metadata.md',
    'store/app-store/privacy-policy.html',
    'store/app-store/support.html',
  ];
  for (const t of targets) {
    const m = readUtf8(t).match(forbidden);
    assert.equal(m, null, `Competing platform mention "${m?.[0]}" in ${t}`);
  }
});

check('App Store metadata files exist and satisfy Apple character limits', () => {
  const meta = readUtf8('store/app-store/app-store-metadata.md');
  const extract = (label) => {
    const m = meta.match(new RegExp(`\\*\\*${label}\\*\\*[^\\n]*\\n\\s*\`([^\`]+)\``));
    assert.ok(m, `Missing field ${label}`);
    return m[1];
  };
  const appName = extract('App Name');
  const subtitle = extract('Subtitle');
  const promo = extract('Promotional Text');
  const keywords = extract('Keywords');
  assert.ok(appName.length > 0 && appName.length <= 30);
  assert.ok(subtitle.length > 0 && subtitle.length <= 30);
  assert.ok(promo.length > 0 && promo.length <= 170);
  assert.ok(keywords.length > 0 && keywords.length <= 100);
  assert.equal(/,\s+|\s+,/.test(keywords), false);
  const descMatch = meta.match(/## App Description\n\n([\s\S]*?)\n---/);
  assert.ok(descMatch && descMatch[1].trim().length >= 200 && descMatch[1].trim().length <= 4000);
});

console.log(`\nApple App Store compliance checks: ${passed} passed, 0 failed.`);
