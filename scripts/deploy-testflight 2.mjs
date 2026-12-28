#!/usr/bin/env node
/**
 * One-command local Mac TestFlight automation for Tiered Tactics (com.tieredtactics.app).
 *
 * Security & Air-Gap Invariants:
 * - Reads local Apple Developer / App Store Connect API Key config from `.env.testflight`,
 *   environment variables, or CLI flags — NEVER commits or prints private keys, Key IDs,
 *   Issuer IDs, or `.p8` file contents to stdout/stderr or logs.
 * - Validates Xcode toolchain & license non-interactively.
 * - Auto-increments `CURRENT_PROJECT_VERSION` in `project.pbxproj`, `APP_BUILD` in
 *   `src/native/mobileBridge.ts`, and `versionCode` in `android/app/build.gradle` in lockstep,
 *   with automatic rollback if any pre-upload step fails.
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_PROJECT_DIR = path.resolve(__dirname, '..');

const TEAM_ID_REGEX = /^[A-Z0-9]{10}$/;
const ASC_KEY_ID_REGEX = /^[A-Z0-9]{8,16}$/;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const PEM_DASHES = '-'.repeat(5);
const PEM_KEY_LABEL = ['PRIVATE', 'KEY'].join(' ');
const PKCS8_PEM_HEADER = `${PEM_DASHES}BEGIN ${PEM_KEY_LABEL}${PEM_DASHES}`;
const PKCS8_PEM_FOOTER = `${PEM_DASHES}END ${PEM_KEY_LABEL}${PEM_DASHES}`;
const PEM_HEADER_PATTERN = `${PEM_DASHES}BEGIN [A-Z0-9 ]*${PEM_KEY_LABEL}${PEM_DASHES}`;
const PEM_FOOTER_PATTERN = `${PEM_DASHES}END [A-Z0-9 ]*${PEM_KEY_LABEL}${PEM_DASHES}`;
const PEM_PRIVATE_KEY_BLOCK_REGEX = new RegExp(
  `${PEM_HEADER_PATTERN}[\\s\\S]*?${PEM_FOOTER_PATTERN}`,
  'g',
);
const PEM_UNCLOSED_PRIVATE_KEY_REGEX = new RegExp(
  `${PEM_HEADER_PATTERN}(?:[ \\t]+[A-Za-z0-9+/=]{16,})*(?:\\r?\\n(?:[ \\t]*(?:Proc-Type|DEK-Info):[^\\r\\n]*|[ \\t]*[A-Za-z0-9+/=]{4,}[ \\t]*(?=\\r?\\n|$)|[ \\t]*(?=\\r?\\n[ \\t]*[A-Za-z0-9+/=]{4,}[ \\t]*(?:\\r?\\n|$))))*`,
  'g',
);
const PEM_HEADER_DETECT_REGEX = new RegExp(PEM_HEADER_PATTERN);
const PEM_FOOTER_DETECT_REGEX = new RegExp(PEM_FOOTER_PATTERN);
const PEM_INLINE_ORPHAN_FOOTER_REGEX = new RegExp(
  `(?:[A-Za-z0-9+/=]{16,}[ \\t]+)?${PEM_FOOTER_PATTERN}`,
  'g',
);
const PEM_FOOTER_LINE_PREFIX_REGEX = new RegExp(`^[ \\t]*${PEM_FOOTER_PATTERN}`);
const PEM_HEADER_FIELD_LINE_REGEX = /^[ \t]*(?:Proc-Type|DEK-Info):[^\r\n]*$/;
const PEM_TAIL_BASE64_LINE_REGEX = /^[ \t]*[A-Za-z0-9+/=]{4,}[ \t]*$/;
const PEM_FULL_BASE64_LINE_REGEX = /^[ \t]*[A-Za-z0-9+/=]{16,}[ \t]*$/;

function redactOrphanedPemFooters(text) {
  if (!PEM_FOOTER_DETECT_REGEX.test(text)) return text;

  const lines = text.split('\n');
  const drop = new Array(lines.length).fill(false);

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    if (!PEM_FOOTER_DETECT_REGEX.test(rawLine)) continue;

    if (PEM_FOOTER_LINE_PREFIX_REGEX.test(rawLine)) {
      for (let j = i - 1; j >= 0; j--) {
        const prev = lines[j].replace(/\r$/, '');
        const isBase64Line =
          j === i - 1
            ? PEM_TAIL_BASE64_LINE_REGEX.test(prev)
            : PEM_FULL_BASE64_LINE_REGEX.test(prev);
        if (isBase64Line || PEM_HEADER_FIELD_LINE_REGEX.test(prev)) {
          drop[j] = true;
          continue;
        }
        if (
          prev.trim() === '' &&
          j > 0 &&
          PEM_HEADER_FIELD_LINE_REGEX.test(lines[j - 1].replace(/\r$/, ''))
        ) {
          drop[j] = true;
          continue;
        }
        break;
      }
    }

    lines[i] = rawLine.replace(PEM_INLINE_ORPHAN_FOOTER_REGEX, '[REDACTED_PRIVATE_KEY]');
  }

  return lines.filter((_, idx) => !drop[idx]).join('\n');
}

export function sanitizeXcodeOutput(input, sensitiveValues = []) {
  if (!input) return '';
  let text = String(input)
    .replace(/\x1b\[[0-9;]*[A-Za-z]/g, '')
    .replace(PEM_PRIVATE_KEY_BLOCK_REGEX, '[REDACTED_PRIVATE_KEY]');

  if (PEM_HEADER_DETECT_REGEX.test(text)) {
    text = text.replace(PEM_UNCLOSED_PRIVATE_KEY_REGEX, '[REDACTED_PRIVATE_KEY]');
  }
  text = redactOrphanedPemFooters(text);

  for (const val of sensitiveValues) {
    if (typeof val === 'string' && val.trim().length >= 4) {
      const escaped = val.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      text = text.replace(new RegExp(escaped, 'g'), '[REDACTED]');
    }
  }

  return text
    .replace(/(-authenticationKey(?:Path|ID|IssuerID))\s+\S+/gi, '$1 [REDACTED]')
    .replace(/[^\s"'=]+\.p8\b/gi, '[REDACTED_KEY_FILE]')
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, '[REDACTED_KEY]')
    .replace(/\b(?:goog|appl|rcb|rco|sk|pk|rk)_[0-9A-Za-z_-]{6,}/g, '[REDACTED_KEY]')
    .replace(/(Bearer|Basic)\s+[A-Za-z0-9._+/=-]+/gi, '$1 [REDACTED]')
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, '[REDACTED_JWT]')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[REDACTED_EMAIL]');
}

export function extractSanitizedTail(input, sensitiveValues = [], maxLines = 18) {
  const sanitized = sanitizeXcodeOutput(input, sensitiveValues);
  if (!sanitized || !Number.isFinite(maxLines) || maxLines <= 0) return '';
  return sanitized.split(/\r?\n/).slice(-Math.floor(maxLines)).join('\n');
}

export function parseSimpleEnvFile(content) {
  const out = {};
  if (typeof content !== 'string') return out;
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const match = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!match) continue;
    const [, key, rawVal] = match;
    let val = rawVal.trim();
    if (
      (val.startsWith('"') && val.endsWith('"') && val.length >= 2) ||
      (val.startsWith("'") && val.endsWith("'") && val.length >= 2)
    ) {
      val = val.slice(1, -1);
    } else {
      const hashIdx = val.indexOf(' #');
      if (hashIdx !== -1) val = val.slice(0, hashIdx).trim();
    }
    out[key] = val;
  }
  return out;
}

export function expandHomePath(filePath, optionsOrHomeDir = os.homedir()) {
  if (typeof filePath !== 'string') return '';
  const trimmed = filePath.trim();
  if (!trimmed) return '';
  const homeDir =
    typeof optionsOrHomeDir === 'string'
      ? optionsOrHomeDir
      : (optionsOrHomeDir?.homeDir ?? os.homedir());
  const baseDir =
    typeof optionsOrHomeDir === 'object' && optionsOrHomeDir?.baseDir
      ? optionsOrHomeDir.baseDir
      : undefined;
  if (trimmed === '~') return homeDir;
  if (trimmed.startsWith('~/')) return path.join(homeDir, trimmed.slice(2));
  if (path.isAbsolute(trimmed)) return path.resolve(trimmed);
  return baseDir ? path.resolve(baseDir, trimmed) : path.resolve(trimmed);
}

export function validateTeamId(teamId) {
  if (typeof teamId !== 'string') return false;
  const trimmed = teamId.trim();
  if (!trimmed || trimmed.includes('REPLACE_WITH')) return false;
  return TEAM_ID_REGEX.test(trimmed);
}

export function validateAscKeyId(keyId) {
  if (typeof keyId !== 'string') return false;
  return ASC_KEY_ID_REGEX.test(keyId.trim());
}

export function validateAscIssuerId(issuerId) {
  if (typeof issuerId !== 'string') return false;
  return UUID_REGEX.test(issuerId.trim());
}

export function validateAscKeyFile(keyPath, options = {}) {
  const safeOptions = options && typeof options === 'object' ? options : {};
  const homeDir = safeOptions.homeDir ?? os.homedir();
  const baseDir = safeOptions.baseDir;
  const resolved = expandHomePath(keyPath, { homeDir, baseDir });
  if (!resolved) {
    return { ok: false, resolvedPath: '', error: 'ASC_KEY_PATH is not set.', modeWarning: null };
  }
  if (!fs.existsSync(resolved)) {
    return {
      ok: false,
      resolvedPath: resolved,
      error: 'App Store Connect .p8 key file does not exist at the configured path.',
      modeWarning: null,
    };
  }
  const st = fs.statSync(resolved);
  if (!st.isFile()) {
    return {
      ok: false,
      resolvedPath: resolved,
      error: 'ASC_KEY_PATH does not point to a regular file.',
      modeWarning: null,
    };
  }
  if (st.size === 0 || st.size > 16_384) {
    return {
      ok: false,
      resolvedPath: resolved,
      error: 'ASC_KEY_PATH file size is invalid for a .p8 private key.',
      modeWarning: null,
    };
  }

  let content = '';
  try {
    content = fs.readFileSync(resolved, 'utf8');
  } catch {
    return {
      ok: false,
      resolvedPath: resolved,
      error: 'Unable to read App Store Connect .p8 key file.',
      modeWarning: null,
    };
  }

  const normalizedLines = content
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((line) => line.trim());
  const headerLineIdx = normalizedLines.indexOf(PKCS8_PEM_HEADER);
  const footerLineIdx =
    headerLineIdx !== -1 ? normalizedLines.indexOf(PKCS8_PEM_FOOTER, headerLineIdx + 1) : -1;
  const hasPemHeader =
    headerLineIdx !== -1 &&
    footerLineIdx !== -1 &&
    normalizedLines.slice(headerLineIdx + 1, footerLineIdx).some((line) => line.length > 0);
  if (!hasPemHeader) {
    return {
      ok: false,
      resolvedPath: resolved,
      error: 'ASC_KEY_PATH file is not a valid PEM PKCS#8 (.p8) private key.',
      modeWarning: null,
    };
  }

  const modeWarning =
    (st.mode & 0o077) !== 0
      ? 'Recommended: tighten .p8 key permissions with `chmod 600 <your-AuthKey.p8>`.'
      : null;

  return { ok: true, resolvedPath: resolved, error: null, modeWarning };
}

export function readCurrentBuildNumbers(pbxprojContent, mobileBridgeContent, androidGradleContent = null) {
  const pbxMatches = [...pbxprojContent.matchAll(/CURRENT_PROJECT_VERSION\s*=\s*([0-9]+);/g)].map(
    (m) => Number.parseInt(m[1], 10),
  );
  if (pbxMatches.length < 2 || pbxMatches.some((n) => !Number.isFinite(n) || n < 1)) {
    throw new Error('Could not parse Debug & Release CURRENT_PROJECT_VERSION in project.pbxproj.');
  }

  const bridgeMatch = mobileBridgeContent.match(/export const APP_BUILD\s*=\s*['"]([0-9]+)['"]/);
  if (!bridgeMatch) {
    throw new Error('Could not parse APP_BUILD in src/native/mobileBridge.ts.');
  }
  const bridgeBuild = Number.parseInt(bridgeMatch[1], 10);
  if (!Number.isFinite(bridgeBuild) || bridgeBuild < 1) {
    throw new Error('Invalid APP_BUILD in src/native/mobileBridge.ts.');
  }

  let androidBuild = null;
  if (typeof androidGradleContent === 'string') {
    const gradleMatch = androidGradleContent.match(/versionCode\s+([0-9]+)\b/);
    if (!gradleMatch) {
      throw new Error('Could not parse versionCode in android/app/build.gradle.');
    }
    androidBuild = Number.parseInt(gradleMatch[1], 10);
    if (!Number.isFinite(androidBuild) || androidBuild < 1) {
      throw new Error('Invalid versionCode in android/app/build.gradle.');
    }
  }

  const pbxMax = Math.max(...pbxMatches);
  return {
    pbxBuilds: pbxMatches,
    pbxMax,
    bridgeBuild,
    androidBuild,
    currentMax: Math.max(pbxMax, bridgeBuild, androidBuild ?? 0),
  };
}

export function computeNextBuildNumber(currentMax, options = {}) {
  if (options.explicitBuild !== null && options.explicitBuild !== undefined) {
    const parsed = Number.parseInt(String(options.explicitBuild), 10);
    if (
      !Number.isFinite(parsed) ||
      parsed < 1 ||
      String(parsed) !== String(options.explicitBuild).trim()
    ) {
      throw new Error(
        `Invalid explicit --build value: "${options.explicitBuild}" (must be a positive integer).`,
      );
    }
    return parsed;
  }
  if (options.noBump) {
    return currentMax;
  }
  return currentMax + 1;
}

export function updateBuildNumbersInStrings(
  pbxprojContent,
  mobileBridgeContent,
  nextBuild,
  androidGradleContent = null,
) {
  const buildStr = String(nextBuild);
  if (!/^[1-9]\d*$/.test(buildStr)) {
    throw new Error(`Invalid build number: ${buildStr}`);
  }

  const nextPbx = pbxprojContent.replace(
    /(CURRENT_PROJECT_VERSION\s*=\s*)[0-9]+(;)/g,
    `$1${buildStr}$2`,
  );
  const nextBridge = mobileBridgeContent.replace(
    /(export const APP_BUILD\s*=\s*['"])[0-9]+(['"])/,
    `$1${buildStr}$2`,
  );
  const nextGradle =
    typeof androidGradleContent === 'string'
      ? androidGradleContent.replace(/(versionCode\s+)[0-9]+\b/, `$1${buildStr}`)
      : null;

  const verify = readCurrentBuildNumbers(nextPbx, nextBridge, nextGradle);
  if (
    verify.bridgeBuild !== nextBuild ||
    !verify.pbxBuilds.every((n) => n === nextBuild) ||
    (nextGradle !== null && verify.androidBuild !== nextBuild)
  ) {
    throw new Error(
      'Failed to synchronize build number across project.pbxproj, mobileBridge.ts, and android/app/build.gradle.',
    );
  }

  return { pbxprojContent: nextPbx, iosBridgeContent: nextBridge, androidGradleContent: nextGradle };
}

export function buildResolvedExportOptionsPlist(basePlistContent, { teamId, destination = 'upload' }) {
  if (!validateTeamId(teamId)) {
    throw new Error('A valid 10-character Apple Team ID is required for ExportOptions.plist.');
  }
  if (destination !== 'upload' && destination !== 'export') {
    throw new Error(`Invalid ExportOptions destination: ${destination}`);
  }

  let next = basePlistContent;
  const setStringKey = (xml, key, val) => {
    const re = new RegExp(`(<key>${key}<\\/key>\\s*<string>)[^<]*(<\\/string>)`);
    if (re.test(xml)) {
      return xml.replace(re, `$1${val}$2`);
    }
    return xml.replace(/<\/dict>/, `\t<key>${key}</key>\n\t<string>${val}</string>\n</dict>`);
  };

  const setBoolKey = (xml, key, boolVal) => {
    const tag = boolVal ? '<true/>' : '<false/>';
    const re = new RegExp(`(<key>${key}<\\/key>\\s*)<(?:true|false)\\/>`);
    if (re.test(xml)) {
      return xml.replace(re, `$1${tag}`);
    }
    return xml.replace(/<\/dict>/, `\t<key>${key}</key>\n\t${tag}\n</dict>`);
  };

  next = setStringKey(next, 'teamID', teamId.trim());
  next = setStringKey(next, 'destination', destination);
  next = setStringKey(next, 'method', 'app-store-connect');
  next = setStringKey(next, 'signingStyle', 'automatic');
  next = setBoolKey(next, 'manageAppVersionAndBuildNumber', false);
  next = setBoolKey(next, 'uploadSymbols', true);
  return next;
}

export function detectXcodeLicenseIssue(output) {
  if (!output) return false;
  return /agreed to the Xcode|Xcode and Apple SDKs license|license agreement/i.test(String(output));
}

export function resolveDeveloperDir({
  currentSelectPath = '',
  envDeveloperDir = '',
  appExists = (p) => fs.existsSync(p),
} = {}) {
  const cleanEnv = String(envDeveloperDir || '').trim();
  if (cleanEnv && cleanEnv.includes('.app/Contents/Developer') && appExists(cleanEnv)) {
    return { developerDir: cleanEnv, switchedFromClt: false };
  }
  const cleanSelect = String(currentSelectPath || '').trim();
  if (cleanSelect && cleanSelect.includes('.app/Contents/Developer') && appExists(cleanSelect)) {
    return { developerDir: cleanSelect, switchedFromClt: false };
  }
  const defaultXcode = '/Applications/Xcode.app/Contents/Developer';
  if (appExists(defaultXcode)) {
    return { developerDir: defaultXcode, switchedFromClt: true };
  }
  return { developerDir: null, switchedFromClt: false };
}

export function parseArgs(argv) {
  const opts = {
    projectDir: DEFAULT_PROJECT_DIR,
    preflightOnly: false,
    dryRun: false,
    archiveOnly: false,
    exportIpaOnly: false,
    noBump: false,
    explicitBuild: null,
    skipTests: false,
    skipBuild: false,
    keepBumpOnError: false,
    teamId: null,
    keyId: null,
    issuerId: null,
    keyPath: null,
    help: false,
    argError: null,
  };

  const readValue = (arg, nextArg) => {
    const eqIdx = arg.indexOf('=');
    if (eqIdx !== -1) {
      return { value: arg.slice(eqIdx + 1), consumedNext: false };
    }
    if (typeof nextArg === 'string' && nextArg.length > 0 && !nextArg.startsWith('-')) {
      return { value: nextArg, consumedNext: true };
    }
    return { value: null, consumedNext: false };
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const flag = arg.includes('=') ? arg.slice(0, arg.indexOf('=')) : arg;

    if (arg === '--help' || arg === '-h') opts.help = true;
    else if (arg === '--preflight' || arg === '--check') opts.preflightOnly = true;
    else if (arg === '--dry-run') opts.dryRun = true;
    else if (arg === '--archive-only') opts.archiveOnly = true;
    else if (arg === '--export-ipa-only') opts.exportIpaOnly = true;
    else if (arg === '--no-bump') opts.noBump = true;
    else if (arg === '--skip-tests') opts.skipTests = true;
    else if (arg === '--skip-build') opts.skipBuild = true;
    else if (arg === '--keep-bump-on-error') opts.keepBumpOnError = true;
    else if (
      flag === '--build' ||
      flag === '--team-id' ||
      flag === '--key-id' ||
      flag === '--issuer-id' ||
      flag === '--key-path'
    ) {
      const { value, consumedNext } = readValue(arg, argv[i + 1]);
      if (value === null || value.trim() === '') {
        opts.argError = `Missing value for ${flag}.`;
        break;
      }
      if (consumedNext) i += 1;
      const clean = value.trim();
      if (flag === '--build') opts.explicitBuild = clean;
      else if (flag === '--team-id') opts.teamId = clean;
      else if (flag === '--key-id') opts.keyId = clean;
      else if (flag === '--issuer-id') opts.issuerId = clean;
      else if (flag === '--key-path') opts.keyPath = clean;
    } else if (arg.startsWith('-')) {
      opts.argError = `Unknown option: ${arg}`;
      break;
    } else {
      opts.argError = `Unexpected positional argument: ${arg}`;
      break;
    }
  }

  if (!opts.argError) {
    if (opts.archiveOnly && opts.exportIpaOnly) {
      opts.argError = 'Cannot combine --archive-only with --export-ipa-only.';
    } else if (opts.noBump && opts.explicitBuild !== null) {
      opts.argError = 'Cannot combine --no-bump with --build.';
    }
  }
  return opts;
}

function writeFileSecureAtomic(targetPath, content, mode = 0o600) {
  const dir = path.dirname(targetPath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = path.join(dir, `.${path.basename(targetPath)}.tmp.${process.pid}.${Date.now()}`);
  try {
    fs.writeFileSync(tmpPath, content, { encoding: 'utf8', mode });
    fs.chmodSync(tmpPath, mode);
    fs.renameSync(tmpPath, targetPath);
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // ignore
    }
    throw err;
  }
}

function runQuietCapture(command, args, options = {}) {
  try {
    const stdout = execFileSync(command, args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      cwd: options.cwd,
      env: options.env ?? process.env,
      timeout: options.timeoutMs,
      maxBuffer: 50 * 1024 * 1024,
    });
    return { ok: true, status: 0, stdout, stderr: '' };
  } catch (err) {
    return {
      ok: false,
      status: typeof err?.status === 'number' ? err.status : 1,
      stdout: typeof err?.stdout === 'string' ? err.stdout : '',
      stderr: typeof err?.stderr === 'string' ? err.stderr : String(err?.message ?? ''),
    };
  }
}

function loadTestflightConfig(projectDir, opts) {
  const tfEnvPath = path.join(projectDir, '.env.testflight');
  const fileConfig = fs.existsSync(tfEnvPath)
    ? parseSimpleEnvFile(fs.readFileSync(tfEnvPath, 'utf8'))
    : {};

  let plistTeamId = '';
  const exportPlistPath = path.join(projectDir, 'ios', 'ExportOptions.plist');
  if (fs.existsSync(exportPlistPath)) {
    const plistRaw = fs.readFileSync(exportPlistPath, 'utf8');
    const m = plistRaw.match(/<key>teamID<\/key>\s*<string>([^<]*)<\/string>/);
    if (m && validateTeamId(m[1])) {
      plistTeamId = m[1].trim();
    }
  }

  const teamId = (
    opts.teamId ||
    process.env.APPLE_TEAM_ID ||
    fileConfig.APPLE_TEAM_ID ||
    plistTeamId ||
    ''
  ).trim();
  const keyId = (opts.keyId || process.env.ASC_KEY_ID || fileConfig.ASC_KEY_ID || '').trim();
  const issuerId = (
    opts.issuerId ||
    process.env.ASC_ISSUER_ID ||
    fileConfig.ASC_ISSUER_ID ||
    ''
  ).trim();
  const keyPathRaw = (
    opts.keyPath ||
    process.env.ASC_KEY_PATH ||
    fileConfig.ASC_KEY_PATH ||
    ''
  ).trim();
  const keyPathFromConfigFile = Boolean(
    !opts.keyPath && !process.env.ASC_KEY_PATH && fileConfig.ASC_KEY_PATH,
  );

  return {
    configFileExists: fs.existsSync(tfEnvPath),
    teamId,
    keyId,
    issuerId,
    keyPathRaw,
    keyPathFromConfigFile,
  };
}

function checkXcodeToolchain() {
  const selectRes = runQuietCapture('xcode-select', ['-p']);
  const currentSelectPath = selectRes.ok ? selectRes.stdout.trim() : '';
  const { developerDir, switchedFromClt } = resolveDeveloperDir({
    currentSelectPath,
    envDeveloperDir: process.env.DEVELOPER_DIR || '',
  });

  if (!developerDir) {
    return {
      ok: false,
      developerDir: null,
      switchedFromClt: false,
      versionLine: null,
      error: 'Xcode.app was not found at /Applications/Xcode.app.',
    };
  }

  const xcodeEnv = { ...process.env, DEVELOPER_DIR: developerDir };
  const verRes = runQuietCapture('xcodebuild', ['-version'], { env: xcodeEnv });
  const versionLine = verRes.ok
    ? verRes.stdout
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
        .join(' · ')
    : null;

  const firstLaunchRes = runQuietCapture('xcodebuild', ['-checkFirstLaunchStatus'], {
    env: xcodeEnv,
    timeoutMs: 15_000,
  });
  const sdksRes = runQuietCapture('xcodebuild', ['-showsdks'], {
    env: xcodeEnv,
    timeoutMs: 15_000,
  });
  const combinedCheck = `${verRes.stdout}\n${verRes.stderr}\n${firstLaunchRes.stdout}\n${firstLaunchRes.stderr}\n${sdksRes.stdout}\n${sdksRes.stderr}`;
  if (!firstLaunchRes.ok || !sdksRes.ok || detectXcodeLicenseIssue(combinedCheck)) {
    return {
      ok: false,
      developerDir,
      switchedFromClt,
      versionLine,
      error:
        'Xcode first-launch / license agreement is pending. Run once in Terminal:\n  sudo xcodebuild -license accept && sudo xcodebuild -runFirstLaunch',
    };
  }

  if (!/-sdk\s+iphoneos/i.test(sdksRes.stdout)) {
    return {
      ok: false,
      developerDir,
      switchedFromClt,
      versionLine,
      error: 'No iOS platform SDK (iphoneos) is installed in Xcode.',
    };
  }

  return { ok: true, developerDir, switchedFromClt, versionLine, error: null };
}

export function runTestFlightDeploy(opts) {
  const projectDir = opts.projectDir || DEFAULT_PROJECT_DIR;
  const pkgPath = path.join(projectDir, 'package.json');
  const pbxprojPath = path.join(projectDir, 'ios', 'App', 'App.xcodeproj', 'project.pbxproj');
  const mobileBridgePath = path.join(projectDir, 'src', 'native', 'mobileBridge.ts');
  const androidGradlePath = path.join(projectDir, 'android', 'app', 'build.gradle');
  const exportPlistPath = path.join(projectDir, 'ios', 'ExportOptions.plist');
  const buildDir = path.join(projectDir, 'ios', 'build');
  const archivePath = path.join(buildDir, 'TieredTactics.xcarchive');
  const exportDir = path.join(buildDir, 'export');
  const spmCacheDir = path.join(buildDir, 'SourcePackages');
  const resolvedPlistPath = path.join(buildDir, 'ExportOptions.resolved.plist');
  const logPath = path.join(buildDir, 'testflight.log');

  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  const marketingVersion = pkg.version;
  const originalPbx = fs.readFileSync(pbxprojPath, 'utf8');
  const originalBridge = fs.readFileSync(mobileBridgePath, 'utf8');
  const originalGradle = fs.existsSync(androidGradlePath)
    ? fs.readFileSync(androidGradlePath, 'utf8')
    : null;
  const buildInfo = readCurrentBuildNumbers(originalPbx, originalBridge, originalGradle);
  const nextBuild = computeNextBuildNumber(buildInfo.currentMax, {
    explicitBuild: opts.explicitBuild,
    noBump: opts.noBump,
  });

  const cfg = loadTestflightConfig(projectDir, opts);
  const needsAscAuth = !opts.archiveOnly;
  const hasAnyAscField = Boolean(cfg.keyId || cfg.issuerId || cfg.keyPathRaw);
  const useAscAuth = needsAscAuth || hasAnyAscField;

  const issues = [];
  const warnings = [];

  if (process.platform !== 'darwin') {
    issues.push('TestFlight archiving and uploading requires macOS with Xcode installed.');
  }
  const xcodeCheck =
    process.platform === 'darwin' ? checkXcodeToolchain() : { ok: false, error: 'Non-macOS host' };
  if (process.platform === 'darwin' && !xcodeCheck.ok) {
    issues.push(xcodeCheck.error);
  }

  if (opts.skipBuild && nextBuild !== buildInfo.currentMax) {
    issues.push(
      `Cannot combine --skip-build with a build number change (${buildInfo.currentMax} -> ${nextBuild}). Remove --skip-build or pass --no-bump.`,
    );
  }

  if (!opts.archiveOnly) {
    if (!fs.existsSync(exportPlistPath)) {
      issues.push('Missing ios/ExportOptions.plist required for xcodebuild -exportArchive.');
    } else if (process.platform === 'darwin') {
      const plistLint = runQuietCapture('plutil', ['-lint', exportPlistPath]);
      if (!plistLint.ok) {
        issues.push('ios/ExportOptions.plist is invalid (failed plutil -lint).');
      }
    }
  }

  if (!validateTeamId(cfg.teamId)) {
    issues.push('APPLE_TEAM_ID is missing or invalid in .env.testflight or --team-id.');
  }

  let validatedKey = { ok: false, resolvedPath: '', error: null, modeWarning: null };
  if (useAscAuth) {
    if (!validateAscKeyId(cfg.keyId)) {
      issues.push('ASC_KEY_ID is missing or invalid in .env.testflight.');
    }
    if (!validateAscIssuerId(cfg.issuerId)) {
      issues.push('ASC_ISSUER_ID is missing or invalid in .env.testflight.');
    }
    validatedKey = validateAscKeyFile(cfg.keyPathRaw, {
      baseDir: cfg.keyPathFromConfigFile ? projectDir : undefined,
    });
    if (!validatedKey.ok) {
      issues.push(validatedKey.error);
    } else if (validatedKey.modeWarning) {
      warnings.push(validatedKey.modeWarning);
    }
  }

  const sensitiveValues = [cfg.keyId, cfg.issuerId, cfg.keyPathRaw, validatedKey.resolvedPath].filter(
    Boolean,
  );

  console.log('=== Tiered Tactics Local TestFlight Automation (secrets redacted) ===');
  console.log(
    `Bundle ID: com.tieredtactics.app · Version: ${marketingVersion} · Build: ${buildInfo.currentMax} -> ${nextBuild}`,
  );
  console.log(
    `Xcode: ${xcodeCheck.ok ? `READY (${xcodeCheck.versionLine || xcodeCheck.developerDir})` : 'ACTION REQUIRED'}`,
  );
  console.log(
    `Config (.env.testflight): ${cfg.configFileExists ? 'FOUND' : 'NOT FOUND (using env/flags)'} · Team ID: ${validateTeamId(cfg.teamId) ? 'VALID' : 'MISSING'} · ASC API Key: ${validatedKey.ok ? 'READY (redacted)' : useAscAuth ? 'MISSING/INVALID' : 'OPTIONAL'}`,
  );

  for (const w of warnings) console.log(`WARN: ${w}`);

  if (issues.length > 0) {
    console.error('\nPreflight failed — resolve the item(s) below:');
    for (const issue of issues) console.error(`  - ${issue}`);
    return { exitCode: 1, issues, nextBuild };
  }

  if (opts.preflightOnly || opts.dryRun) {
    console.log('\nPreflight PASSED.');
    return { exitCode: 0, issues: [], nextBuild };
  }

  const xcodeEnv = { ...process.env, DEVELOPER_DIR: xcodeCheck.developerDir };
  let bumpedFiles = false;
  let didBuildMobile = false;

  const appendSanitizedLog = (header, text) => {
    fs.mkdirSync(buildDir, { recursive: true });
    const sanitized = sanitizeXcodeOutput(text, sensitiveValues);
    const entry = `\n===== ${header} (${new Date().toISOString()}) =====\n${sanitized}\n`;
    fs.appendFileSync(logPath, entry, { encoding: 'utf8', mode: 0o600 });
    fs.chmodSync(logPath, 0o600);
  };

  try {
    fs.mkdirSync(buildDir, { recursive: true });
    writeFileSecureAtomic(logPath, `# Tiered Tactics TestFlight Build Log (sanitized)\n`, 0o600);

    if (nextBuild !== buildInfo.currentMax) {
      console.log(`\n[Build #] Updating build number: ${buildInfo.currentMax} -> ${nextBuild}...`);
      const updated = updateBuildNumbersInStrings(
        originalPbx,
        originalBridge,
        nextBuild,
        originalGradle,
      );
      fs.writeFileSync(pbxprojPath, updated.pbxprojContent, 'utf8');
      fs.writeFileSync(mobileBridgePath, updated.iosBridgeContent, 'utf8');
      if (updated.androidGradleContent !== null) {
        fs.writeFileSync(androidGradlePath, updated.androidGradleContent, 'utf8');
      }
      bumpedFiles = true;
    }

    if (!opts.skipBuild) {
      console.log('\n[Build] Running `npm run build:mobile`...');
      const buildRes = runQuietCapture('npm', ['run', 'build:mobile'], {
        cwd: projectDir,
        env: xcodeEnv,
      });
      appendSanitizedLog('npm run build:mobile', `${buildRes.stdout}\n${buildRes.stderr}`);
      if (!buildRes.ok) {
        throw new Error(`\`npm run build:mobile\` failed (exit ${buildRes.status}). Check ios/build/testflight.log.`);
      }
      didBuildMobile = true;
      console.log('  OK: Web bundle built and synced to iOS & Android native assets.');
    }

    if (!opts.skipTests) {
      console.log('\n[Verify] Running `npm test`...');
      const testRes = runQuietCapture('npm', ['test'], { cwd: projectDir, env: xcodeEnv });
      appendSanitizedLog('npm test', `${testRes.stdout}\n${testRes.stderr}`);
      if (!testRes.ok) {
        const tail = extractSanitizedTail(`${testRes.stderr}\n${testRes.stdout}`, sensitiveValues, 18);
        throw new Error(`\`npm test\` failed (exit ${testRes.status}).\n${tail}`);
      }
      console.log('  OK: TypeScript, unit tests, and App Store + Play Store compliance audits passed.');
    }

    fs.rmSync(archivePath, { recursive: true, force: true });
    fs.rmSync(exportDir, { recursive: true, force: true });

    console.log('\n[Archive] Running `xcodebuild archive` (Release · generic/platform=iOS)...');
    const ascAuthArgs =
      useAscAuth && validatedKey.ok
        ? [
            '-authenticationKeyPath',
            validatedKey.resolvedPath,
            '-authenticationKeyID',
            cfg.keyId,
            '-authenticationKeyIssuerID',
            cfg.issuerId,
          ]
        : [];

    const archiveArgs = [
      '-project',
      path.join(projectDir, 'ios', 'App', 'App.xcodeproj'),
      '-scheme',
      'App',
      '-configuration',
      'Release',
      '-destination',
      'generic/platform=iOS',
      '-archivePath',
      archivePath,
      '-clonedSourcePackagesDirPath',
      spmCacheDir,
      '-allowProvisioningUpdates',
      ...ascAuthArgs,
      `DEVELOPMENT_TEAM=${cfg.teamId}`,
      'CODE_SIGN_STYLE=Automatic',
      `CURRENT_PROJECT_VERSION=${nextBuild}`,
      `MARKETING_VERSION=${marketingVersion}`,
      'clean',
      'archive',
    ];

    const archiveRes = runQuietCapture('xcodebuild', archiveArgs, {
      cwd: projectDir,
      env: xcodeEnv,
    });
    appendSanitizedLog('xcodebuild archive', `${archiveRes.stdout}\n${archiveRes.stderr}`);
    if (!archiveRes.ok) {
      const tail = extractSanitizedTail(`${archiveRes.stderr}\n${archiveRes.stdout}`, sensitiveValues, 24);
      throw new Error(
        `\`xcodebuild archive\` failed (exit ${archiveRes.status}).\nLast sanitized lines:\n${tail}\nFull sanitized log: ios/build/testflight.log`,
      );
    }
    console.log(`  OK: Archive created at ios/build/TieredTactics.xcarchive`);

    if (!opts.archiveOnly) {
      const destination = opts.exportIpaOnly ? 'export' : 'upload';
      const basePlist = fs.readFileSync(exportPlistPath, 'utf8');
      const resolvedPlist = buildResolvedExportOptionsPlist(basePlist, {
        teamId: cfg.teamId,
        destination,
      });
      writeFileSecureAtomic(resolvedPlistPath, resolvedPlist, 0o600);

      const lintRes = runQuietCapture('plutil', ['-lint', resolvedPlistPath]);
      if (!lintRes.ok) {
        throw new Error('Generated ExportOptions.resolved.plist failed plutil -lint.');
      }

      console.log(
        `\n[Upload] Running \`xcodebuild -exportArchive\` (destination=${destination}, App Store Connect)...`,
      );
      const exportArgs = [
        '-exportArchive',
        '-archivePath',
        archivePath,
        '-exportOptionsPlist',
        resolvedPlistPath,
        '-exportPath',
        exportDir,
        '-allowProvisioningUpdates',
        ...ascAuthArgs,
      ];

      const exportRes = runQuietCapture('xcodebuild', exportArgs, {
        cwd: projectDir,
        env: xcodeEnv,
      });
      appendSanitizedLog('xcodebuild -exportArchive', `${exportRes.stdout}\n${exportRes.stderr}`);
      if (!exportRes.ok) {
        const combined = `${exportRes.stderr}\n${exportRes.stdout}`;
        const tail = extractSanitizedTail(combined, sensitiveValues, 24);
        const missingAppRecord =
          /App record with bundle identifier|No suitable application records were found/i.test(
            combined,
          );
        const hint = missingAppRecord
          ? '\n\nAction required (one-time manual step — Apple ASC API has no POST /v1/apps):\n' +
            '  1. Open https://appstoreconnect.apple.com -> My Apps -> + -> New App\n' +
            '  2. Select Platform: iOS, Name: Tiered Tactics, Bundle ID: com.tieredtactics.app, SKU: TIEREDTACTICS-IOS-001\n' +
            '  3. Re-run: npm run testflight -- --no-bump'
          : '';
        throw new Error(
          `\`xcodebuild -exportArchive\` failed (exit ${exportRes.status}).\nLast sanitized lines:\n${tail}\nFull sanitized log: ios/build/testflight.log${hint}`,
        );
      }

      console.log(
        destination === 'upload'
          ? `\nSUCCESS: Tiered Tactics ${marketingVersion} (Build ${nextBuild}) uploaded to App Store Connect / TestFlight!`
          : `\nSUCCESS: Signed .ipa exported to ios/build/export/ (Version ${marketingVersion}, Build ${nextBuild}).`,
      );
    } else {
      console.log(
        `\nSUCCESS: Local Release archive ready at ios/build/TieredTactics.xcarchive (Version ${marketingVersion}, Build ${nextBuild}).`,
      );
    }

    return { exitCode: 0, issues: [], nextBuild };
  } catch (err) {
    if (bumpedFiles && !opts.keepBumpOnError) {
      fs.writeFileSync(pbxprojPath, originalPbx, 'utf8');
      fs.writeFileSync(mobileBridgePath, originalBridge, 'utf8');
      if (originalGradle !== null) {
        fs.writeFileSync(androidGradlePath, originalGradle, 'utf8');
      }
      if (didBuildMobile) {
        runQuietCapture('npm', ['run', 'build:mobile'], { cwd: projectDir, env: xcodeEnv });
      }
      console.error(
        `Rolled back build number to ${buildInfo.currentMax} (pass --keep-bump-on-error to retain).`,
      );
    }
    const safeMsg = sanitizeXcodeOutput(err instanceof Error ? err.message : String(err), sensitiveValues);
    console.error(`\nERROR: ${safeMsg}`);
    return { exitCode: 1, issues: [safeMsg], nextBuild };
  } finally {
    if (fs.existsSync(resolvedPlistPath)) {
      fs.rmSync(resolvedPlistPath, { force: true });
    }
  }
}

const isMainModule =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isMainModule) {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log('Usage: node scripts/deploy-testflight.mjs [--preflight|--dry-run|--archive-only|--export-ipa-only|--no-bump|--build <n>|--skip-tests|--skip-build]');
    process.exit(0);
  }
  if (opts.argError) {
    console.error(`Argument error: ${sanitizeXcodeOutput(opts.argError)}`);
    process.exit(1);
  }
  const { exitCode } = runTestFlightDeploy(opts);
  process.exit(exitCode);
}
