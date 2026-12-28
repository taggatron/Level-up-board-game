#!/usr/bin/env node
/**
 * Google Play Store Android Release Builder for Tiered Tactics (com.tieredtactics.app).
 * Automatically locates JDK 21 & Android SDK, ensures local.properties is present,
 * syncs Capacitor Android assets, runs Play Store compliance audit, and compiles
 * Release APK and/or Google Play App Bundle (.aab).
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const ANDROID_DIR = path.join(ROOT, 'android');

function findJavaHome() {
  const candidates = [
    process.env.JAVA_HOME,
    '/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home',
    '/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home',
    '/opt/homebrew/opt/openjdk/libexec/openjdk.jdk/Contents/Home',
    '/Applications/Android Studio.app/Contents/jbr/Contents/Home',
  ].filter(Boolean);

  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'bin', 'java'))) {
      return dir;
    }
  }
  throw new Error('Could not locate a JDK (Java 17/21). Install openjdk@21 or Android Studio.');
}

function findAndroidSdk() {
  const candidates = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    path.join(os.homedir(), 'Library', 'Android', 'sdk'),
    path.join(os.homedir(), 'Android', 'Sdk'),
  ].filter(Boolean);

  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'platforms'))) {
      return dir;
    }
  }
  throw new Error('Could not locate Android SDK. Set ANDROID_HOME or install via Android Studio.');
}

const args = new Set(process.argv.slice(2));
const buildApk = args.has('--apk') || args.has('--both') || args.size === 0;
const buildAab = args.has('--aab') || args.has('--both') || args.size === 0;
const skipSync = args.has('--skip-sync');

const javaHome = findJavaHome();
const androidSdk = findAndroidSdk();

const env = {
  ...process.env,
  JAVA_HOME: javaHome,
  ANDROID_HOME: androidSdk,
  ANDROID_SDK_ROOT: androidSdk,
  PATH: `${path.join(javaHome, 'bin')}:${path.join(androidSdk, 'platform-tools')}:${process.env.PATH || ''}`,
};

const localPropsPath = path.join(ANDROID_DIR, 'local.properties');
if (!fs.existsSync(localPropsPath)) {
  fs.writeFileSync(localPropsPath, `sdk.dir=${androidSdk.replace(/\\/g, '\\\\')}\n`, 'utf8');
}

console.log('=== Tiered Tactics Google Play Store Build ===');
console.log(`JAVA_HOME: ${javaHome}`);
console.log(`ANDROID_HOME: ${androidSdk}`);
console.log(
  `Upload Keystore: ${fs.existsSync(path.join(ANDROID_DIR, 'keystore.properties')) ? 'CONFIGURED (signed release)' : 'NOT CONFIGURED (unsigned release — configure android/keystore.properties for Play upload)'}`,
);

if (!skipSync) {
  console.log('\n[1/3] Building web bundle & syncing Capacitor Android...');
  execFileSync('npm', ['run', 'build:android'], { cwd: ROOT, env, stdio: 'inherit' });

  console.log('\n[2/3] Running Google Play Store compliance audit...');
  execFileSync('npm', ['run', 'check:android'], { cwd: ROOT, env, stdio: 'inherit' });
}

const tasks = [];
if (buildApk) tasks.push('assembleRelease');
if (buildAab) tasks.push('bundleRelease');

console.log(`\n[3/3] Running Gradle tasks: ${tasks.join(' ')}...`);
const gradlew = process.platform === 'win32' ? 'gradlew.bat' : './gradlew';
execFileSync(gradlew, tasks, { cwd: ANDROID_DIR, env, stdio: 'inherit' });

const outputs = [
  path.join(ANDROID_DIR, 'app', 'build', 'outputs', 'bundle', 'release', 'app-release.aab'),
  path.join(ANDROID_DIR, 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk'),
  path.join(ANDROID_DIR, 'app', 'build', 'outputs', 'apk', 'release', 'app-release-unsigned.apk'),
];

console.log('\nGenerated Android release artifacts:');
for (const out of outputs) {
  if (fs.existsSync(out)) {
    const mb = (fs.statSync(out).size / (1024 * 1024)).toFixed(2);
    console.log(`  - ${path.relative(ROOT, out)} (${mb} MB)`);
  }
}
