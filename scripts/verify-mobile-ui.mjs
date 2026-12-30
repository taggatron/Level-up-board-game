import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, '..');

let playwright;
try {
  playwright = await import('playwright');
} catch {
  // Fallback to sibling Dinoherder node_modules if running locally without duplicating playwright install
  const siblingRequire = createRequire(
    path.resolve(root, '..', 'Dinoherder', 'package.json'),
  );
  playwright = siblingRequire('playwright');
}

const { chromium } = playwright;

assert.ok(
  existsSync(path.join(root, 'dist', 'index.html')),
  'Missing dist/index.html — run `npm run build` before `npm run test:ui`.',
);

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      server.close(() => resolve(port));
    });
  });
}

async function waitForHttp(url, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // booting
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

const port = await getFreePort();
const localVite = path.join(root, 'node_modules', '.bin', 'vite');
const server = spawn(
  existsSync(localVite) ? localVite : 'npx',
  existsSync(localVite)
    ? ['preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort']
    : ['vite', 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'],
  { cwd: root, stdio: 'pipe' },
);

const baseUrl = `http://127.0.0.1:${port}`;
let browser = null;
let passed = 0;

async function check(name, fn) {
  await fn();
  passed++;
  console.log(`PASS: ${name}`);
}

async function createMobileContext(viewport, safeInsets, userAgent) {
  const context = await browser.newContext({
    viewport,
    hasTouch: true,
    isMobile: viewport.width < 900 && viewport.height < 900 ? true : viewport.width < 700,
    userAgent,
  });
  await context.addInitScript((insets) => {
    document.addEventListener('DOMContentLoaded', () => {
      const s = document.documentElement.style;
      s.setProperty('--sat', `${insets.top}px`);
      s.setProperty('--sar', `${insets.right}px`);
      s.setProperty('--sab', `${insets.bottom}px`);
      s.setProperty('--sal', `${insets.left}px`);
    });
  }, safeInsets);
  return context;
}

const IPHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const IPAD_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const ANDROID_UA =
  'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

try {
  await waitForHttp(`${baseUrl}/`);
  browser = await chromium.launch({
    headless: true,
    args: ['--use-gl=angle', '--use-angle=swiftshader'],
  });

  // 1. iPhone Portrait (393x852): Offline Solo vs Bot, Zero External Requests, Deck Picker, Mobile Score Strip, Human + Bot Bonus Turn Race Guard, About & Privacy Reset
  await check('iPhone Portrait (393x852): Zero external requests, Mobile HUD Score Strip, Solo + Bot Bonus turn handoff (no premature idle), About & Privacy Reset', async () => {
    const context = await createMobileContext(
      { width: 393, height: 852 },
      { top: 59, right: 0, bottom: 34, left: 0 },
      IPHONE_UA,
    );
    const page = await context.newPage();
    const errors = [];
    const externalRequests = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    page.on('request', (req) => {
      const url = req.url();
      if (!url.startsWith(baseUrl) && !url.startsWith('data:') && !url.startsWith('blob:')) {
        externalRequests.push(url);
      }
    });

    await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });
    await page.locator('#home-screen').waitFor({ state: 'visible' });

    const homeOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    assert.equal(homeOverflow, false, 'iPhone Portrait Home screen has horizontal overflow');

    // Select Physics deck & customize player name
    await page.locator('#btn-deck-physics').click();
    await page.locator('#input-player1-name').fill('Tesla');

    // Open About & Privacy modal -> verify platform-neutral copy + test two-step Reset Data
    await page.locator('#btn-header-about-privacy').click();
    await page.locator('#about-privacy-title').waitFor({ state: 'visible' });
    const modalText = (await page.locator('[role="dialog"]').textContent()) || '';
    assert.ok(modalText.includes('Zero Cross-App Tracking'));
    assert.ok(modalText.includes('Version 1.0.0'));
    assert.equal(modalText.includes('NSPrivacyTracking'), false, 'Shared UI should not expose raw iOS plist keys');
    await page.locator('#btn-reset-local-data').click();
    await page.locator('#btn-reset-local-data').click();
    assert.ok(((await page.locator('#btn-reset-local-data').textContent()) || '').includes('Reset Done'));
    await page.locator('#btn-close-about-privacy').click();
    await page.locator('#about-privacy-title').waitFor({ state: 'hidden' });

    // Start Solo vs Bot match
    await page.locator('#btn-deck-chemistry_c1').click();
    await page.locator('#btn-play-solo').click();
    await page.locator('#game-scene-viewport').waitFor({ state: 'visible' });
    await page.locator('#btn-start-turn').waitFor({ state: 'visible' });
    await page.locator('#hud-score-mobile').waitFor({ state: 'visible' });

    // Turn 0 (Player 1): draw card -> answer -> wait until Bot's turn (turnCount === 1)
    await page.locator('#btn-start-turn').click();
    await page.locator('#trivia-card-modal').waitFor({ state: 'visible', timeout: 8000 });
    await page.locator('#trivia-question-text').waitFor({ state: 'visible' });

    const modalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    assert.equal(modalOverflow, false, 'iPhone Portrait Trivia modal has horizontal overflow');

    await page.locator('#trivia-card-modal button[data-option-index="0"]').click();
    await page.locator('#trivia-card-modal').waitFor({ state: 'hidden', timeout: 8000 });
    await page.waitForFunction(() => JSON.parse(window.render_game_to_text()).turnCount === 1, {
      timeout: 8000,
    });

    // Turn 1 (Bot turn + Human Bonus Chance): answer quickly and assert #btn-start-turn NEVER reappears on turnCount=1
    await page.locator('#btn-start-turn').waitFor({ state: 'visible', timeout: 6000 });
    await page.locator('#btn-start-turn').click();
    await page.locator('#trivia-card-modal').waitFor({ state: 'visible', timeout: 8000 });
    await page.locator('#btn-skip-bonus').waitFor({ state: 'visible' });
    await page.locator('#trivia-card-modal button[data-option-index="0"]').click();

    let sawBotAnswering = false;
    let prematureIdleOnBotTurn = false;
    const deadline = Date.now() + 10000;
    while (Date.now() < deadline) {
      const snap = await page.evaluate(() => ({
        state: JSON.parse(window.render_game_to_text()),
        btnVisible: Boolean(document.getElementById('btn-start-turn')),
      }));
      if (snap.state.phase === 'bot_answering') sawBotAnswering = true;
      if (snap.state.turnCount === 1 && (snap.state.phase === 'idle' || snap.btnVisible)) {
        prematureIdleOnBotTurn = true;
      }
      if (snap.state.turnCount === 2 && snap.state.phase === 'idle') break;
      await page.waitForTimeout(150);
    }
    const afterBotState = JSON.parse(await page.evaluate(() => window.render_game_to_text()));
    assert.equal(sawBotAnswering, true, 'Bot turn should transition cleanly through bot_answering after human bonus answer');
    assert.equal(prematureIdleOnBotTurn, false, 'Bot turn must never flash back to idle / READY button before turnCount advances');
    assert.equal(afterBotState.turnCount, 2, 'Turn count should advance cleanly from 1 to 2 after Bot turn');

    // Return to main menu cleanly
    await page.locator('#btn-hud-leave').click();
    await page.locator('#home-screen').waitFor({ state: 'visible' });

    assert.deepEqual(externalRequests, [], `Unexpected external requests during offline play: ${externalRequests.join(', ')}`);
    assert.deepEqual(errors, [], `Console/page errors on iPhone Portrait: ${errors.join(' | ')}`);
    await context.close();
  });

  // 2. iPhone Landscape (852x393) & iPhone SE Landscape (667x375): Pass & Play + Trivia Modal Fits Without Clipping
  await check('iPhone Landscape (852x393) & iPhone SE Landscape (667x375): Pass & Play & unclipped Trivia Modal', async () => {
    for (const [label, viewport, insets] of [
      ['iPhone Landscape', { width: 852, height: 393 }, { top: 0, right: 59, bottom: 21, left: 59 }],
      ['iPhone SE Landscape', { width: 667, height: 375 }, { top: 0, right: 0, bottom: 0, left: 0 }],
    ]) {
      const context = await createMobileContext(viewport, insets, IPHONE_UA);
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text());
      });

      await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });
      await page.locator('#btn-play-pass-and-play').click();
      await page.locator('#btn-start-turn').waitFor({ state: 'visible' });
      await page.locator('#btn-start-turn').click();
      await page.locator('#trivia-card-modal').waitFor({ state: 'visible', timeout: 8000 });

      const dialogMetrics = await page.evaluate(() => {
        const dialog = document.querySelector('#trivia-card-modal .safe-area-dialog');
        const r = dialog ? dialog.getBoundingClientRect() : null;
        return {
          overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
          fitsHeight: r ? r.height <= window.innerHeight + 1 : false,
          topOk: r ? r.top >= -1 : false,
          bottomOk: r ? r.bottom <= window.innerHeight + 1 : false,
        };
      });
      assert.equal(dialogMetrics.overflowX, false, `${label}: horizontal overflow`);
      assert.equal(dialogMetrics.fitsHeight, true, `${label}: Trivia modal taller than viewport`);
      assert.equal(dialogMetrics.topOk && dialogMetrics.bottomOk, true, `${label}: Trivia modal clipped vertically`);
      assert.deepEqual(errors, [], `Errors on ${label}: ${errors.join(' | ')}`);
      await context.close();
    }
  });

  // 3. iPad Portrait, iPad Landscape, iPad Slide Over (320x1024), Android Phone (412x915) & Android Tablet (1280x800)
  await check('iPad Universal (Portrait/Landscape/Slide Over) & Android Phone/Tablet: zero overflow & unclipped HUD', async () => {
    for (const [label, viewport, insets, ua] of [
      ['iPad Portrait', { width: 820, height: 1180 }, { top: 24, right: 0, bottom: 20, left: 0 }, IPAD_UA],
      ['iPad Landscape', { width: 1180, height: 820 }, { top: 24, right: 0, bottom: 20, left: 0 }, IPAD_UA],
      ['iPad Slide Over', { width: 320, height: 1024 }, { top: 24, right: 0, bottom: 20, left: 0 }, IPAD_UA],
      ['Android Phone Portrait', { width: 412, height: 915 }, { top: 36, right: 0, bottom: 24, left: 0 }, ANDROID_UA],
      ['Android Tablet Landscape', { width: 1280, height: 800 }, { top: 24, right: 0, bottom: 16, left: 0 }, ANDROID_UA],
    ]) {
      const context = await createMobileContext(viewport, insets, ua);
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text());
      });

      await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });
      await page.locator('#home-screen').waitFor({ state: 'visible' });
      const startOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      );
      assert.equal(startOverflow, false, `${label}: Home screen horizontal overflow`);

      await page.locator('#btn-play-solo').click();
      await page.locator('#btn-start-turn').waitFor({ state: 'visible' });

      const clipped = await page.evaluate(() => {
        const bad = [];
        for (const id of ['btn-hud-mute', 'btn-hud-about', 'btn-hud-leave', 'btn-start-turn', 'hud-turn-banner']) {
          const el = document.getElementById(id);
          if (!el) continue;
          const r = el.getBoundingClientRect();
          if (r.left < -1 || r.right > window.innerWidth + 1 || r.top < -1 || r.bottom > window.innerHeight + 1) {
            bad.push(id);
          }
        }
        return bad;
      });
      assert.deepEqual(clipped, [], `${label}: clipped HUD controls: ${clipped.join(', ')}`);
      assert.deepEqual(errors, [], `Errors on ${label}: ${errors.join(' | ')}`);
      await context.close();
    }
  });

  await check('Science Ascent touch controls, feedback, Fire power and offline resume', async () => {
    const context = await createMobileContext(
      {width: 390, height: 844}, {top: 47, right: 0, bottom: 34, left: 0}, IPHONE_UA,
    );
    const page = await context.newPage();
    await page.emulateMedia({reducedMotion: 'reduce'});
    const state = () => page.evaluate(() => JSON.parse(window.render_game_to_text()));
    const tap = selector => page.locator(selector).first().tap();
    const errors = [];
    page.on('pageerror', e => errors.push(e.name));
    page.on('request', r => {
      if (/^https?:/.test(r.url()) && !r.url().startsWith(baseUrl + '/')) errors.push('external request');
    });
    await page.goto(baseUrl);
    await tap('#btn-science-ascent');
    await tap('#sa-mode-practice');
    for (const id of ['physics', 'biology', 'optics']) {
      await tap('#island-' + id);
      await page.locator('.sa-art').evaluate(image => image.decode());
      await tap('.sa-hint');
      await page.locator('.sa-hint-copy').waitFor();
      await tap('.sa-header button');
    }
    await tap('#island-chemistry');
    await tap('.chem-jar');
    await page.locator('.sa-feedback').waitFor();
    assert.equal((await state()).level, 0);
    await page.locator('.chem-jar').nth(1).tap();
    await tap('.sa-power:enabled');
    await tap('.sa-next');
    await tap('.chem-control');
    await page.locator('.sa-next').waitFor();
    assert.equal((await state()).level, 3);
    await page.reload();
    await tap('#btn-science-ascent');
    await tap('#sa-mode-practice');
    await tap('#island-chemistry');
    await page.locator('.sa-power[data-active="true"]').waitFor();
    const resumed = await state();
    assert.equal(resumed.level, 3);
    assert.equal(resumed.index, 2);
    assert.deepEqual(errors, []);
    await context.close();
  });

  await check('Science Ascent 3D space course: all 5 levels fit unobstructed on one screen (portrait, SE, landscape, desktop) with visible evidence, contextual inputs, Shield & bot handoff', async () => {
    // Verify one-screen framing (all 8 outer corners of all 5 tiers strictly between HUD and dock!)
    // AND visible puzzle evidence across portrait, SE portrait, SE landscape, landscape, and desktop.
    for (const [label, viewport, insets, ua] of [
      ['iPhone SE Portrait', {width: 375, height: 667}, {top: 0, right: 0, bottom: 0, left: 0}, IPHONE_UA],
      ['iPhone Portrait', {width: 390, height: 844}, {top: 47, right: 0, bottom: 34, left: 0}, IPHONE_UA],
      ['iPhone SE Landscape', {width: 667, height: 375}, {top: 0, right: 0, bottom: 0, left: 0}, IPHONE_UA],
      ['iPhone Landscape', {width: 852, height: 393}, {top: 0, right: 59, bottom: 21, left: 59}, IPHONE_UA],
      ['Desktop Browser', {width: 1440, height: 900}, {top: 0, right: 0, bottom: 0, left: 0}, IPHONE_UA],
    ]) {
      const ctx = await createMobileContext(viewport, insets, ua);
      const p = await ctx.newPage();
      await p.emulateMedia({reducedMotion: 'reduce'});
      await p.goto(baseUrl);
      await p.locator('#btn-science-ascent').tap();
      await p.locator('#sa-mode-pass').tap();
      await p.locator('#island-physics').tap();
      await p.locator('.race-canvas').waitFor({ state: 'visible' });
      await p.locator('#btn-race-ready').waitFor({ state: 'visible' });
      await p.waitForTimeout(180);
      await p.evaluate(() => window.advanceTime?.(60));
      const idleMetrics = await p.evaluate(() => {
        const b = window.__scienceBoardBounds;
        const hud = document.querySelector('.race-hud-top')?.getBoundingClientRect();
        const ready = document.querySelector('.race-ready-pill')?.getBoundingClientRect();
        const vh = window.innerHeight;
        return {
          b,
          boardTopPx: b ? (1 - b.maxY) * 0.5 * vh : -1,
          boardBottomPx: b ? (1 - b.minY) * 0.5 * vh : 9999,
          hudBottomPx: hud ? hud.bottom : 0,
          readyTopPx: ready ? ready.top : vh,
          overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
        };
      });
      assert.ok(idleMetrics.b && idleMetrics.b.tiers === 5, `${label}: expected 5 diagonal tiers`);
      assert.ok(
        idleMetrics.b.minX >= -1 && idleMetrics.b.maxX <= 1 && idleMetrics.b.minY >= -1 && idleMetrics.b.maxY <= 1,
        `${label} (idle): all 5 levels must fit inside one screen, got ${JSON.stringify(idleMetrics.b)}`,
      );
      assert.ok(
        idleMetrics.boardTopPx >= idleMetrics.hudBottomPx - 4 && idleMetrics.boardBottomPx <= idleMetrics.readyTopPx + 4,
        `${label} (idle): board (${idleMetrics.boardTopPx.toFixed(0)}..${idleMetrics.boardBottomPx.toFixed(0)}) must clear HUD (${idleMetrics.hudBottomPx.toFixed(0)}) & READY pill (${idleMetrics.readyTopPx.toFixed(0)})`,
      );
      assert.equal(idleMetrics.overflow, false, `${label}: horizontal overflow in Science Ascent`);
      // Inputs must be hidden until user taps READY
      assert.equal(await p.locator('.race-dock').count(), 0, `${label}: inputs should stay hidden before tapping READY`);

      // Open Slider Dock + Hint -> verify evidence stays visible (even in landscape!) AND all 5 levels clear the dock!
      await p.locator('#btn-race-ready').tap();
      await p.locator('.race-dock-slider').waitFor({ state: 'visible' });
      await p.locator('[aria-label="Hint"]').tap();
      await p.waitForTimeout(180);
      await p.evaluate(() => window.advanceTime?.(60));
      const dockMetrics = await p.evaluate(() => {
        const b = window.__scienceBoardBounds;
        const hud = document.querySelector('.race-hud-top')?.getBoundingClientRect();
        const dock = document.querySelector('.race-dock')?.getBoundingClientRect();
        const ev = document.querySelector('.race-evidence');
        const evRect = ev ? ev.getBoundingClientRect() : null;
        const vh = window.innerHeight;
        return {
          b,
          boardTopPx: b ? (1 - b.maxY) * 0.5 * vh : -1,
          boardBottomPx: b ? (1 - b.minY) * 0.5 * vh : 9999,
          hudBottomPx: hud ? hud.bottom : 0,
          dockTopPx: dock ? dock.top : vh,
          evVisible: Boolean(ev && getComputedStyle(ev).display !== 'none' && evRect && evRect.height > 4),
          overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
        };
      });
      assert.equal(dockMetrics.evVisible, true, `${label}: .race-evidence containing puzzle numbers must NEVER be hidden!`);
      assert.equal(dockMetrics.overflow, false, `${label} (dock open): horizontal overflow`);
      assert.ok(
        dockMetrics.boardTopPx >= dockMetrics.hudBottomPx - 4 && dockMetrics.boardBottomPx <= dockMetrics.dockTopPx + 4,
        `${label} (dock+hint): all 5 levels (${dockMetrics.boardTopPx.toFixed(0)}..${dockMetrics.boardBottomPx.toFixed(0)}) must stay strictly between HUD (${dockMetrics.hudBottomPx.toFixed(0)}) & Dock (${dockMetrics.dockTopPx.toFixed(0)})`,
      );
      await ctx.close();
    }

    const context = await createMobileContext(
      {width: 390, height: 844}, {top: 47, right: 0, bottom: 34, left: 0}, IPHONE_UA,
    );
    const page = await context.newPage();
    await page.emulateMedia({reducedMotion: 'reduce'});
    const state = () => page.evaluate(() => JSON.parse(window.render_game_to_text()));
    const tap = selector => page.locator(selector).first().tap();
    const errors = [];
    page.on('pageerror', e => errors.push(e.name));
    page.on('request', r => {
      if (/^https?:/.test(r.url()) && !r.url().startsWith(baseUrl + '/')) errors.push('external request');
    });
    const push = async (count, direction, power = null) => {
      await page.locator('#btn-race-ready').waitFor({ state: 'visible' });
      await tap('#btn-race-ready');
      await page.locator('.race-dock').waitFor({ state: 'visible' });
      if (power) await tap(`.race-power[data-power="${power}"]`);
      for (let i = 0; i < count; i++) await tap(`[aria-label="${direction} setting"]`);
      await tap('.race-submit');
      await page.locator('.race-continue').waitFor();
    };
    await page.goto(baseUrl);
    await tap('#btn-science-ascent');
    await tap('#sa-mode-pass');
    await tap('#island-physics');
    await page.locator('.race-canvas').waitFor({ state: 'visible' });
    await page.locator('#btn-race-ready').waitFor({ state: 'visible' });
    // Default shows all 5 levels on one screen (overview === true); toggle Focus zoom and back
    assert.equal((await state()).overview, true);
    assert.ok(await page.locator('.race-canvas').evaluate(c => c.width > 1 && c.height > 1));
    await tap('.race-view-toggle');
    assert.equal((await state()).overview, false);
    await tap('.race-view-toggle');
    assert.equal((await state()).overview, true);

    // Peek button hides controls back to READY pill cleanly
    await tap('#btn-race-ready');
    await page.locator('.race-dock-slider').waitFor({ state: 'visible' });
    await tap('[aria-label="Peek at 3D board"]');
    await page.locator('#btn-race-ready').waitFor({ state: 'visible' });

    // Yellow tier 0 (6 N, initial 8 -> -2)
    await push(2, 'Decrease');
    assert.deepEqual((await state()).board, [1, 0]);
    await tap('.race-continue');
    // Red tier 0 (12 N, initial 8 -> +4)
    await push(4, 'Increase');
    assert.deepEqual((await state()).board, [1, 1]);
    await tap('.race-continue');
    // Yellow tier 1 (6 m, initial 7 -> -1) with Shield armed
    await push(1, 'Decrease', 'shield');
    assert.deepEqual((await state()).shield, [true, false]);

    await tap('[aria-label="Back to islands"]');
    await tap('#sa-mode-bot');
    await tap('#island-physics');
    await push(2, 'Decrease');
    const result = await state();
    assert.equal(result.turnCount, 2);
    assert.equal(result.last.actor, 1);
    assert.equal(result.turn, 0);
    assert.equal(result.board[0], 1);
    assert.deepEqual(errors, []);
    await context.close();
  });

  await check('Science Ascent Tier-4 summit victory celebration pre-warm (zero lazy shader compiles across Space, Shield, Ice & Victory) & rematch', async () => {
    const context = await createMobileContext(
      {width: 390, height: 844}, {top: 47, right: 0, bottom: 34, left: 0}, IPHONE_UA,
    );
    await context.addInitScript(() => {
      window.__shaderLinkCount = 0;
      for (const proto of [WebGLRenderingContext.prototype, WebGL2RenderingContext.prototype]) {
        const orig = proto.linkProgram;
        proto.linkProgram = function (...args) {
          window.__shaderLinkCount++;
          return orig.apply(this, args);
        };
      }
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    const state = () => page.evaluate(() => JSON.parse(window.render_game_to_text()));
    const tap = selector => page.locator(selector).first().tap();

    await page.goto(baseUrl);
    await tap('#btn-science-ascent');
    await tap('#sa-mode-pass');
    await tap('#island-chemistry');
    await page.locator('.race-canvas').waitFor({ state: 'visible' });
    await page.waitForTimeout(250);
    await page.evaluate(() => window.advanceTime?.(100));

    const compilesAfterMount = await page.evaluate(() => window.__shaderLinkCount);
    assert.ok(compilesAfterMount > 0, 'WebGL shaders should compile during initial mount');

    // Chemistry variant 0 (Yellow) answers across 4 stages (tiers 0..3): [0 (Chalk), 2g, 2 (Fine powder), 4J]
    const solveChemYellow = async (tier, power = null) => {
      await page.locator('#btn-race-ready').waitFor({ state: 'visible', timeout: 5000 });
      await tap('#btn-race-ready');
      await page.locator('.race-dock').waitFor({ state: 'visible' });
      if (power) await tap(`.race-power[data-power="${power}"]`);
      const st = await state();
      const answers = [0, 2, 2, 4];
      const target = answers[tier];
      if (st.question.choices) {
        await page.locator('.race-options button').nth(target).tap();
      } else {
        const diff = target - st.question.value;
        const dir = diff > 0 ? 'Increase' : 'Decrease';
        for (let i = 0; i < Math.abs(diff); i++) await tap(`[aria-label="${dir} setting"]`);
      }
      await tap('.race-submit');
      await page.evaluate(() => window.advanceTime?.(1250));
      if (tier < 3) await page.locator('.race-continue').waitFor({ state: 'visible', timeout: 5000 });
      else await page.locator('button', { hasText: 'Race again' }).waitFor({ state: 'visible', timeout: 5000 });
    };
    const missChemRed = async () => {
      await page.locator('#btn-race-ready').waitFor({ state: 'visible', timeout: 5000 });
      await tap('#btn-race-ready');
      await page.locator('.race-dock').waitFor({ state: 'visible' });
      const st = await state();
      if (st.question.choices) {
        const idx = st.question.choices.findIndex(c => c.includes('Table salt') || c.includes('lump'));
        await page.locator('.race-options button').nth(Math.max(0, idx)).tap();
      } else {
        const dir = st.question.value > st.question.min ? 'Decrease' : 'Increase';
        await tap(`[aria-label="${dir} setting"]`);
      }
      await tap('.race-submit');
      await page.evaluate(() => window.advanceTime?.(1250));
      await page.locator('.race-continue').waitFor({ state: 'visible', timeout: 5000 });
    };

    // Yellow 0->1 (e=1), Red misses; Yellow 1->2 (e=2), Red misses;
    // Yellow 2->3 (Ice, e=1), Red misses (thaws); Yellow 3->4 (Shield + WIN!)
    for (let tier = 0; tier < 4; tier++) {
      const power = tier === 2 ? 'ice' : tier === 3 ? 'shield' : null;
      await solveChemYellow(tier, power);
      if (tier < 3) {
        await tap('.race-continue');
        await missChemRed();
        await tap('.race-continue');
      }
    }

    const won = await state();
    assert.equal(won.winner, 0, 'Yellow should reach Tier-4 summit victory');
    assert.deepEqual(won.board, [4, 0]);
    await page.evaluate(() => window.advanceTime?.(450));
    const compilesAfterVictory = await page.evaluate(() => window.__shaderLinkCount);
    assert.equal(
      compilesAfterVictory,
      compilesAfterMount,
      `Expected 0 lazy shader compilations across Space, Shield, Ice & Tier-4 Victory, got +${compilesAfterVictory - compilesAfterMount}`,
    );

    // Rematch resets cleanly back to tier 0 with winner === null AND reuses WebGL context (0 extra shader compiles!)
    await page.locator('button', { hasText: 'Race again' }).tap();
    await page.waitForTimeout(150);
    await page.evaluate(() => window.advanceTime?.(100));
    const restarted = await state();
    assert.equal(restarted.winner, null);
    assert.deepEqual(restarted.board, [0, 0]);
    const compilesAfterRematch = await page.evaluate(() => window.__shaderLinkCount);
    assert.equal(
      compilesAfterRematch,
      compilesAfterMount,
      `Expected 0 shader recompilations on rematch, got +${compilesAfterRematch - compilesAfterMount}`,
    );
    assert.deepEqual(errors, [], `Console/page errors during Summit Victory: ${errors.join(' | ')}`);
    await context.close();
  });

  console.log(`\nMobile UI verification: ${passed} passed, 0 failed.`);
} finally {
  if (browser) await browser.close().catch(() => {});
  server.kill('SIGTERM');
}
