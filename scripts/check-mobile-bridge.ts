import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ImpactStyle, NotificationType } from '@capacitor/haptics';
import {
  APP_BUILD,
  APP_VERSION,
  hideNativeSplashScreen,
  initNativeMobileExperience,
  shareRoomCode,
  triggerHapticImpact,
  triggerHapticNotification,
  type NativeMobileRuntime,
} from '../src/native/mobileBridge.ts';
import {
  formatFirebaseAuthError,
  formatFirestoreError,
  isRequiresRecentLoginError,
  OperationType,
} from '../src/lib/firebase.ts';
import { resolveGraphicsProfile } from '../src/game/graphicsProfile.ts';
import {
  buildResolvedExportOptionsPlist,
  computeNextBuildNumber,
  extractSanitizedTail,
  parseArgs,
  parseSimpleEnvFile,
  readCurrentBuildNumbers,
  sanitizeXcodeOutput,
  updateBuildNumbersInStrings,
  validateAscIssuerId,
  validateAscKeyFile,
  validateAscKeyId,
  validateTeamId,
} from './deploy-testflight.mjs';

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed++;
  console.log(`PASS: ${name}`);
}

await test('APP_VERSION and APP_BUILD are valid semver/integer strings', () => {
  assert.match(APP_VERSION, /^\d+\.\d+\.\d+$/);
  assert.match(APP_BUILD, /^[1-9]\d*$/);
});

await test('resolveGraphicsProfile tunes DPR, shadows, AA & particles across desktop, iOS, Android & reduced motion', () => {
  const desktop = resolveGraphicsProfile({
    platform: 'web',
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15',
    hardwareConcurrency: 10,
  });
  assert.equal(desktop.tier, 'high');
  assert.deepEqual(desktop.dpr, [1, 2]);
  assert.equal(desktop.shadowMapSize, 1024);
  assert.equal(desktop.antialias, true);
  assert.equal(desktop.useDeskBumpMap, true);

  const iphone = resolveGraphicsProfile({
    platform: 'ios',
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)',
    maxTouchPoints: 5,
  });
  assert.equal(iphone.tier, 'medium');
  assert.deepEqual(iphone.dpr, [1, 1.5]);
  assert.equal(iphone.shadowMapSize, 512);
  assert.equal(iphone.roundedBoxSmoothness, 2);
  assert.equal(iphone.useClearcoat, false);

  const androidMid = resolveGraphicsProfile({
    platform: 'android',
    userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36',
    deviceMemoryGb: 8,
    hardwareConcurrency: 8,
  });
  assert.equal(androidMid.tier, 'medium');
  assert.deepEqual(androidMid.dpr, [1, 1.5]);
  assert.equal(androidMid.shadowMapSize, 512);

  const androidLow = resolveGraphicsProfile({
    platform: 'android',
    userAgent: 'Mozilla/5.0 (Linux; Android 12; Moto G) AppleWebKit/537.36',
    deviceMemoryGb: 2,
    hardwareConcurrency: 4,
  });
  assert.equal(androidLow.tier, 'low');
  assert.deepEqual(androidLow.dpr, [1, 1.25]);
  assert.equal(androidLow.antialias, false);
  assert.equal(androidLow.useDeskBumpMap, false);

  const reduced = resolveGraphicsProfile({
    platform: 'ios',
    prefersReducedMotion: true,
  });
  assert.equal(reduced.tier, 'low');
  assert.equal(reduced.reducedMotion, true);
  assert.equal(reduced.confettiCount, 0);
});

await test('hideNativeSplashScreen and initNativeMobileExperience handle native lifecycle & Android back button', async () => {
  const calls: string[] = [];
  let appStateCb: ((s: { isActive: boolean }) => void) | null = null;
  let backCb: ((e: { canGoBack: boolean }) => void) | null = null;
  let removed = 0;

  const mockRuntime: NativeMobileRuntime = {
    isNativePlatform: () => true,
    getPlatform: () => 'android',
    splashHide: async () => {
      calls.push('splashHide');
    },
    statusBarSetStyle: async () => {
      calls.push('statusBarSetStyle');
    },
    statusBarHide: async () => {
      calls.push('statusBarHide');
    },
    addAppStateListener: async (cb) => {
      appStateCb = cb;
      return {
        remove: async () => {
          removed++;
        },
      };
    },
    addBackButtonListener: async (cb) => {
      backCb = cb;
      return {
        remove: async () => {
          removed++;
        },
      };
    },
    minimizeApp: async () => {
      calls.push('minimizeApp');
    },
    exitApp: async () => {
      calls.push('exitApp');
    },
    share: async () => {
      calls.push('share');
    },
    impact: async (style) => {
      calls.push(`impact:${style}`);
    },
    notification: async (type) => {
      calls.push(`notif:${type}`);
    },
  };

  await hideNativeSplashScreen(mockRuntime);
  assert.ok(calls.includes('splashHide'));

  const events: string[] = [];
  let handleBack = true;
  const dispose = initNativeMobileExperience(
    {
      onAppActiveChange: (active) => events.push(`active:${active}`),
      onHardwareBackButton: () => {
        events.push(`back:${handleBack}`);
        return handleBack;
      },
    },
    mockRuntime,
  );
  await Promise.resolve();
  appStateCb?.({ isActive: false });
  appStateCb?.({ isActive: true });
  backCb?.({ canGoBack: true });
  assert.equal(calls.includes('minimizeApp'), false, 'Handled back button must not minimize app');
  handleBack = false;
  backCb?.({ canGoBack: false });
  await Promise.resolve();
  assert.ok(calls.includes('minimizeApp'), 'Unhandled back button on Home screen must minimize app');
  assert.deepEqual(events, ['active:false', 'active:true', 'back:true', 'back:false']);

  triggerHapticImpact('heavy', mockRuntime);
  triggerHapticNotification('success', mockRuntime);
  assert.ok(calls.includes(`impact:${ImpactStyle.Heavy}`));
  assert.ok(calls.includes(`notif:${NotificationType.Success}`));

  dispose();
  await Promise.resolve();
  assert.equal(removed, 2);
});

await test('shareRoomCode supports native share, cancel handling, and rejects empty room code', async () => {
  const empty = await shareRoomCode('   ');
  assert.equal(empty.ok, false);

  const shared = await shareRoomCode('ROOM1234', 'Alex', {
    isNativePlatform: () => true,
    share: async (opts) => {
      assert.ok(opts.text.includes('ROOM1234'));
      assert.ok(opts.text.includes('Alex'));
    },
  });
  assert.equal(shared.ok, true);
  assert.equal(shared.method, 'native_share');

  const canceled = await shareRoomCode('ROOM1234', 'Alex', {
    isNativePlatform: () => true,
    share: async () => {
      throw new Error('Share canceled by user');
    },
  });
  assert.equal(canceled.ok, false);
  assert.equal(canceled.canceled, true);
});

await test('Firebase error formatters return friendly messages without raw leaks', () => {
  assert.ok(formatFirebaseAuthError({ code: 'auth/network-request-failed' }).includes('offline'));
  assert.ok(formatFirebaseAuthError({ code: 'auth/invalid-credential' }).includes('Invalid email'));
  assert.equal(isRequiresRecentLoginError({ code: 'auth/requires-recent-login' }), true);
  assert.equal(isRequiresRecentLoginError({ code: 'auth/wrong-password' }), false);
  assert.ok(
    formatFirestoreError(new Error('Missing or insufficient permissions'), OperationType.UPDATE, 'games/1').includes(
      'could not be completed',
    ),
  );
});

await test('TestFlight automation sanitizes PEM blocks, orphaned footers, tokens, emails, and key paths', () => {
  const header = `${'-'.repeat(5)}BEGIN PRIVATE KEY${'-'.repeat(5)}`;
  const footer = `${'-'.repeat(5)}END PRIVATE KEY${'-'.repeat(5)}`;
  const raw = [
    'xcodebuild -authenticationKeyPath /Users/dev/AuthKey_ABC1234567.p8 -authenticationKeyID ABC1234567',
    `${header}\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQ==\n${footer}`,
    'MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQ==',
    footer,
    'contact user@example.com with Bearer secret_token_12345',
  ].join('\n');

  const cleaned = sanitizeXcodeOutput(raw, ['ABC1234567']);
  assert.equal(cleaned.includes('MIIEvQIB'), false, 'Base64 private key body must be redacted');
  assert.equal(cleaned.includes('ABC1234567'), false, 'Key ID must be redacted');
  assert.equal(cleaned.includes('user@example.com'), false, 'Email must be redacted');
  assert.equal(cleaned.includes('secret_token_12345'), false, 'Bearer token must be redacted');

  const tail = extractSanitizedTail(raw, ['ABC1234567'], 2);
  assert.equal(tail.includes('MIIEvQIB'), false);
});

await test('TestFlight automation validates config, bumps build numbers in lockstep, and builds ExportOptions.plist', () => {
  assert.equal(validateTeamId('A1B2C3D4E5'), true);
  assert.equal(validateTeamId('REPLACE_WITH_TEAM'), false);
  assert.equal(validateAscKeyId('AB12CD34EF'), true);
  assert.equal(validateAscIssuerId('123e4567-e89b-12d3-a456-426614174000'), true);
  assert.equal(validateAscIssuerId('not-a-uuid'), false);

  const parsedEnv = parseSimpleEnvFile('APPLE_TEAM_ID="A1B2C3D4E5"\n# comment\nASC_KEY_ID=AB12CD34EF # inline');
  assert.equal(parsedEnv.APPLE_TEAM_ID, 'A1B2C3D4E5');
  assert.equal(parsedEnv.ASC_KEY_ID, 'AB12CD34EF');

  const fakePbx = 'CURRENT_PROJECT_VERSION = 1;\nCURRENT_PROJECT_VERSION = 1;\n';
  const fakeBridge = "export const APP_BUILD = '1';\n";
  const fakeGradle = '        versionCode 1\n        versionName "1.0.0"\n';
  const current = readCurrentBuildNumbers(fakePbx, fakeBridge, fakeGradle);
  assert.equal(current.currentMax, 1);
  assert.equal(current.androidBuild, 1);
  assert.equal(computeNextBuildNumber(1, {}), 2);
  assert.equal(computeNextBuildNumber(1, { noBump: true }), 1);
  assert.equal(computeNextBuildNumber(1, { explicitBuild: '7' }), 7);

  const updated = updateBuildNumbersInStrings(fakePbx, fakeBridge, 4, fakeGradle);
  const verified = readCurrentBuildNumbers(
    updated.pbxprojContent,
    updated.iosBridgeContent,
    updated.androidGradleContent,
  );
  assert.equal(verified.currentMax, 4);
  assert.equal(verified.androidBuild, 4);

  const basePlist = `<?xml version="1.0"?><plist version="1.0"><dict><key>teamID</key><string>REPLACE</string></dict></plist>`;
  const resolved = buildResolvedExportOptionsPlist(basePlist, { teamId: 'A1B2C3D4E5', destination: 'upload' });
  assert.ok(resolved.includes('<string>A1B2C3D4E5</string>'));
  assert.ok(resolved.includes('<key>manageAppVersionAndBuildNumber</key>\n\t<false/>'));

  const argsErr = parseArgs(['--archive-only', '--export-ipa-only']);
  assert.ok(argsErr.argError);

  // Temp valid .p8 file validation
  const tmpFile = path.join(os.tmpdir(), `tt-test-key-${process.pid}.p8`);
  const header = `${'-'.repeat(5)}BEGIN PRIVATE KEY${'-'.repeat(5)}`;
  const footer = `${'-'.repeat(5)}END PRIVATE KEY${'-'.repeat(5)}`;
  try {
    fs.writeFileSync(tmpFile, `${header}\nFAKEBASE64DATA\n${footer}\n`, { mode: 0o600 });
    const res = validateAscKeyFile(tmpFile);
    assert.equal(res.ok, true);
  } finally {
    fs.rmSync(tmpFile, { force: true });
  }
});

console.log(`\nMobile bridge & TestFlight unit tests: ${passed} passed, 0 failed.`);
