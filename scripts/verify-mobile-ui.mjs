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
      const hollowCheck = await page.evaluate(() => {
        const tokens = Array.from(document.querySelectorAll('.sa-token'));
        return tokens.map((el) => {
          const style = getComputedStyle(el);
          const svg = el.querySelector('svg.sa-token-svg');
          const evenOddPaths = svg ? svg.querySelectorAll('path[fill-rule="evenodd"]').length : 0;
          return { bg: style.backgroundColor, bgImg: style.backgroundImage, evenOddPaths };
        });
      });
      assert.ok(hollowCheck.length >= 1, `${id}: expected at least one 2D practice counter (.sa-token)`);
      for (const tok of hollowCheck) {
        assert.equal(tok.bgImg, 'none', `${id}: .sa-token must not have a solid filled CSS gradient background`);
        assert.ok(tok.evenOddPaths >= 2, `${id}: .sa-token must render a hollow evenodd SVG frame`);
      }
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
    const fireHoleCheck = await page.evaluate(() => {
      const tok = document.querySelector('.chem-moving .sa-token');
      const fire = tok?.querySelector('.sa-fire');
      if (!tok || !fire) return null;
      const tr = tok.getBoundingClientRect();
      const fr = fire.getBoundingClientRect();
      return {
        fireDisplay: getComputedStyle(fire).display,
        fireBottomFrac: (fr.bottom - tr.top) / Math.max(1, tr.height),
      };
    });
    assert.ok(fireHoleCheck && fireHoleCheck.fireDisplay === 'block', 'Chemistry Set on Fire must render active flames');
    assert.ok(
      fireHoleCheck.fireBottomFrac <= 0.36,
      `Chemistry .sa-fire must stay above the hollow center hole (got bottomFrac=${fireHoleCheck.fireBottomFrac.toFixed(3)})`,
    );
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
      // Verify HUD counter chips are hollow outline SVGs (no center fill) and not displaced by .race-avatar flame rules
      const chipMetrics = await p.evaluate(() =>
        Array.from(document.querySelectorAll('.race-hud-chip .race-chip')).map((chip) => {
          const svg = chip.querySelector('svg');
          const shape = svg?.querySelector('rect, polygon');
          return {
            bgImg: getComputedStyle(chip).backgroundImage,
            svgPos: svg ? getComputedStyle(svg).position : null,
            shapeFill: shape ? getComputedStyle(shape).fill : null,
            shapeStroke: shape ? getComputedStyle(shape).stroke : null,
          };
        }),
      );
      assert.equal(chipMetrics.length, 2, `${label}: expected 2 HUD counter chips`);
      for (const cm of chipMetrics) {
        assert.equal(cm.bgImg, 'none', `${label}: .race-chip must not use a solid filled background`);
        assert.equal(cm.svgPos, 'static', `${label}: .race-chip svg must not be displaced by flame positioning`);
        assert.equal(cm.shapeFill, 'none', `${label}: .race-chip shape must have hollow fill: none`);
      }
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

  await check('3D Board Styles & Rewards: rotatable miniature 3D boards (unlocked & locked), tap vs drag, coalesced rendering, context-loss/fallback, reduced motion & responsive carousel', async () => {
    // A. Desktop (1280x900): 4-column grid, all 4 3D canvases render non-blank frames, drag rotates unlocked & locked boards without falsely selecting, coalesces burst pointermoves, and quick-tap selects unlocked board
    {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      const page = await ctx.newPage();
      await page.addInitScript(() => {
        window.__webglContexts = [];
        window.__drawImageCalls = 0;
        const origGetCtx = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (type, ...args) {
          const res = origGetCtx.call(this, type, ...args);
          if (res && (type === 'webgl' || type === 'webgl2')) {
            window.__webglContexts.push(res);
          }
          return res;
        };
        const origDraw = CanvasRenderingContext2D.prototype.drawImage;
        CanvasRenderingContext2D.prototype.drawImage = function (...args) {
          window.__drawImageCalls++;
          return origDraw.apply(this, args);
        };
      });
      const errors = [];
      const externalRequests = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
      page.on('request', (req) => {
        const url = req.url();
        if (!url.startsWith(baseUrl) && !url.startsWith('data:') && !url.startsWith('blob:')) {
          externalRequests.push(url);
        }
      });

      await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });
      await page.locator('#board-rewards-section').scrollIntoViewIfNeeded();
      await page.waitForTimeout(450);

      const desktopStats = await page.evaluate(() => {
        const out = {};
        for (const el of document.querySelectorAll('[data-board-preview]')) {
          const id = el.getAttribute('data-board-preview');
          const canvas = el.querySelector('canvas');
          const ctx2d = canvas ? canvas.getContext('2d') : null;
          let opaquePixels = 0;
          if (canvas && ctx2d && canvas.width > 0 && canvas.height > 0) {
            const data = ctx2d.getImageData(0, 0, canvas.width, canvas.height).data;
            for (let i = 3; i < data.length; i += 4) if (data[i] > 16) opaquePixels++;
          }
          out[id] = {
            w: canvas ? canvas.width : 0,
            h: canvas ? canvas.height : 0,
            opaquePixels,
            yaw: el.getAttribute('data-yaw'),
          };
        }
        const controls = document.getElementById('board-carousel-controls');
        return {
          out,
          controlsHidden: controls ? getComputedStyle(controls).display === 'none' : false,
          overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
        };
      });

      assert.equal(desktopStats.overflowX, false, 'Desktop Home screen must have zero horizontal overflow');
      assert.equal(desktopStats.controlsHidden, true, 'Desktop wide layout should hide mobile carousel arrows/dots');
      for (const id of ['sunlit_wood', 'classic_wood', 'toybox_bright', 'obsidian_glass']) {
        assert.ok(desktopStats.out[id]?.w > 80 && desktopStats.out[id]?.h > 60, `Desktop 3D preview ${id} canvas must have valid dimensions`);
        assert.ok(desktopStats.out[id]?.opaquePixels > 500, `Desktop 3D preview ${id} must render non-blank 3D pixels`);
      }

      // Drag unlocked classic_wood >= 60px -> must rotate 3D board WITHOUT selecting classic_wood
      const walnutPreview = page.locator('[data-board-preview="classic_wood"]');
      const yawBefore = Number(await walnutPreview.getAttribute('data-yaw'));
      const box = await walnutPreview.boundingBox();
      await page.mouse.move(box.x + box.width * 0.25, box.y + box.height * 0.5);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width * 0.85, box.y + box.height * 0.35, { steps: 8 });
      await page.mouse.up();
      await page.waitForTimeout(120);
      const yawAfter = Number(await walnutPreview.getAttribute('data-yaw'));
      assert.ok(Math.abs(yawAfter - yawBefore) > 0.25, `Dragging classic_wood should rotate 3D yaw (${yawBefore} -> ${yawAfter})`);
      const stateAfterDrag = JSON.parse(await page.evaluate(() => window.render_game_to_text()));
      assert.equal(stateAfterDrag.selectedBoard, 'sunlit_wood', 'Dragging a 3D preview must not accidentally switch active board');

      // Rapid burst of 20 pointermoves inside one frame must coalesce to zero synchronous blits (rendered on RAF)
      const syncBlits = await page.evaluate(({ x, y }) => {
        const el = document.querySelector('[data-board-preview="sunlit_wood"]');
        window.__drawImageCalls = 0;
        el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 21, button: 0, clientX: x, clientY: y }));
        for (let i = 1; i <= 20; i++) {
          el.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 21, clientX: x + i * 3, clientY: y }));
        }
        el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 21, clientX: x + 60, clientY: y }));
        return window.__drawImageCalls;
      }, { x: box.x + 15, y: box.y + 40 });
      assert.equal(syncBlits, 0, `Rapid pointermove burst must coalesce onto RAF instead of blitting synchronously (${syncBlits})`);

      // Quick-tap (< 6px) directly on unlocked classic_wood 3D preview selects classic_wood
      await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.5);
      await page.waitForTimeout(80);
      const stateAfterQuickTap = JSON.parse(await page.evaluate(() => window.render_game_to_text()));
      assert.equal(stateAfterQuickTap.selectedBoard, 'classic_wood', 'Quick-tapping unlocked 3D preview should select classic_wood');

      // Drag locked obsidian_glass -> must still rotate smoothly while keeping select button disabled
      const obsPreview = page.locator('[data-board-preview="obsidian_glass"]');
      const obsYawBefore = Number(await obsPreview.getAttribute('data-yaw'));
      const obsBox = await obsPreview.boundingBox();
      await page.mouse.move(obsBox.x + obsBox.width * 0.25, obsBox.y + obsBox.height * 0.5);
      await page.mouse.down();
      await page.mouse.move(obsBox.x + obsBox.width * 0.8, obsBox.y + obsBox.height * 0.4, { steps: 8 });
      await page.mouse.up();
      await page.waitForTimeout(120);
      const obsYawAfter = Number(await obsPreview.getAttribute('data-yaw'));
      assert.ok(Math.abs(obsYawAfter - obsYawBefore) > 0.25, 'Locked 3D board previews must remain rotatable for inspection');
      assert.equal(await page.locator('#btn-board-obsidian_glass').isDisabled(), true, 'Locked board select button must remain disabled');

      // Keyboard ArrowRight rotates and clicking sunlit_wood button selects back to sunlit_wood
      await obsPreview.focus();
      const kbBefore = Number(await obsPreview.getAttribute('data-yaw'));
      await page.keyboard.press('ArrowRight');
      const kbAfter = Number(await obsPreview.getAttribute('data-yaw'));
      assert.notEqual(kbAfter, kbBefore, 'Keyboard ArrowRight should rotate focused 3D board preview');

      await page.locator('#btn-board-sunlit_wood').click();
      const stateAfterSelect = JSON.parse(await page.evaluate(() => window.render_game_to_text()));
      assert.equal(stateAfterSelect.selectedBoard, 'sunlit_wood', 'Clicking unlocked board button should select sunlit_wood');

      // WebGL Context Loss & Restore: losing context must preserve non-blank 2D snapshots (never wipe to 0 pixels) and restore cleanly
      const opaqueCounts = () => page.evaluate(() => {
        const out = {};
        for (const el of document.querySelectorAll('[data-board-preview]')) {
          const id = el.getAttribute('data-board-preview');
          const c = el.querySelector('canvas');
          let n = 0;
          if (c && c.width > 0) {
            const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
            for (let i = 3; i < d.length; i += 4) if (d[i] > 16) n++;
          }
          out[id] = n;
        }
        return out;
      });
      await page.evaluate(() => {
        const gl = window.__webglContexts[0];
        const ext = gl && gl.getExtension('WEBGL_lose_context');
        window.__loseExt = ext;
        ext && ext.loseContext();
      });
      await page.waitForTimeout(300);
      const duringLoss = await opaqueCounts();
      for (const id of ['sunlit_wood', 'classic_wood', 'toybox_bright', 'obsidian_glass']) {
        assert.ok(duringLoss[id] > 500, `WebGL context loss must preserve rendered 3D preview for ${id} (got ${duringLoss[id]} opaque px)`);
      }
      await page.evaluate(() => { window.__loseExt && window.__loseExt.restoreContext(); });
      await page.waitForTimeout(350);
      const afterRestore = await opaqueCounts();
      for (const id of ['sunlit_wood', 'classic_wood', 'toybox_bright', 'obsidian_glass']) {
        assert.ok(afterRestore[id] > 500, `WebGL context restore must render ${id} cleanly (got ${afterRestore[id]} opaque px)`);
      }

      assert.deepEqual(externalRequests, [], `Unexpected external requests on 3D Board Showcase: ${externalRequests.join(', ')}`);
      assert.deepEqual(errors, [], `Desktop 3D Board Showcase errors: ${errors.join(' | ')}`);
      await ctx.close();
    }

    // B. WebGL Unavailable Fallback: renders 2D swatches cleanly with ZERO console/page errors
    {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      const page = await ctx.newPage();
      await page.addInitScript(() => {
        const orig = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (type, ...args) {
          if (type === 'webgl' || type === 'webgl2' || type === 'experimental-webgl') return null;
          return orig.call(this, type, ...args);
        };
      });
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

      await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });
      await page.waitForTimeout(200);
      const fallbackCount = await page.locator('[data-board-fallback]').count();
      assert.equal(fallbackCount, 4, `Expected 4 graceful 2D fallback swatches when WebGL is unavailable, got ${fallbackCount}`);
      assert.deepEqual(errors, [], `WebGL unavailable fallback must produce zero console errors: ${errors.join(' | ')}`);
      await ctx.close();
    }

    // C. prefers-reduced-motion: reduce -> 0 idle RAFs and instant carousel scroll (no smooth scroll override)
    {
      const ctx = await browser.newContext({
        viewport: { width: 393, height: 852 },
        hasTouch: true,
        isMobile: true,
        reducedMotion: 'reduce',
        userAgent: IPHONE_UA,
      });
      const page = await ctx.newPage();
      await page.addInitScript(() => {
        window.__rafCount = 0;
        const origRaf = window.requestAnimationFrame;
        window.requestAnimationFrame = function (cb) {
          window.__rafCount++;
          return origRaf.call(this, cb);
        };
      });
      await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });
      await page.locator('#board-rewards-section').scrollIntoViewIfNeeded();
      await page.waitForTimeout(300);
      const rafStart = await page.evaluate(() => window.__rafCount);
      await page.waitForTimeout(600);
      const rafEnd = await page.evaluate(() => window.__rafCount);
      const scrollBehavior = await page.evaluate(() =>
        getComputedStyle(document.getElementById('board-styles-carousel')).scrollBehavior,
      );
      assert.equal(rafEnd - rafStart, 0, `prefers-reduced-motion must run 0 idle RAFs (got ${rafEnd - rafStart})`);
      assert.notEqual(scrollBehavior, 'smooth', 'prefers-reduced-motion must disable CSS scroll-behavior: smooth on carousel');
      await ctx.close();
    }

    // D. Narrow / Mobile / Tablet Carousels (iPhone Portrait 393, iPad Slide Over 320, iPad Portrait 768, iPhone Landscape 852):
    // Verify zero page overflow, ALL 4 slides reachable with strictly increasing scrollLeft, touch-drag + multi-touch safety, and WebGL disposal/remount
    for (const [label, viewport, insets, ua, testLifecycle] of [
      ['iPhone Portrait 393', { width: 393, height: 852 }, { top: 59, right: 0, bottom: 34, left: 0 }, IPHONE_UA, true],
      ['iPad Slide Over 320', { width: 320, height: 1024 }, { top: 24, right: 0, bottom: 20, left: 0 }, IPAD_UA, true],
      ['iPad Portrait 768', { width: 768, height: 1024 }, { top: 24, right: 0, bottom: 20, left: 0 }, IPAD_UA, false],
      ['iPhone Landscape 852', { width: 852, height: 393 }, { top: 0, right: 59, bottom: 21, left: 59 }, IPHONE_UA, false],
    ]) {
      const ctx = await createMobileContext(viewport, insets, ua);
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

      await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });
      await page.locator('#board-rewards-section').scrollIntoViewIfNeeded();
      await page.waitForTimeout(350);

      const m = await page.evaluate(() => {
        const car = document.getElementById('board-styles-carousel');
        const ctrl = document.getElementById('board-carousel-controls');
        const stage = document.querySelector('[data-board-preview="sunlit_wood"]');
        return {
          overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
          scrollWidth: car ? car.scrollWidth : 0,
          clientWidth: car ? car.clientWidth : 0,
          controlsVisible: ctrl ? getComputedStyle(ctrl).display !== 'none' : false,
          touchAction: stage ? getComputedStyle(stage).touchAction : '',
        };
      });
      assert.equal(m.overflowX, false, `${label}: horizontal page overflow with board carousel`);
      assert.ok(m.scrollWidth > m.clientWidth + 100, `${label}: carousel must be horizontally scrollable (${m.scrollWidth} vs ${m.clientWidth})`);
      assert.equal(m.controlsVisible, true, `${label}: mobile carousel navigation controls must be visible`);
      assert.equal(m.touchAction, 'pan-y', `${label}: 3D preview should allow vertical page scroll (pan-y) while capturing horizontal spin`);
      assert.equal(await page.locator('#btn-board-carousel-prev').isDisabled(), true, `${label}: Prev should be disabled on first slide`);

      // Step through ALL slides 0 -> 1 -> 2 -> 3 and verify strictly increasing scrollLeft & synced active dot
      const expectedSlideNames = ['Boutique Tabletop', 'Evening Walnut', 'Crisp Toybox', 'Neo-Lounge Glass'];
      let prevScrollLeft = 0;
      for (let targetIdx = 1; targetIdx <= 3; targetIdx++) {
        await page.locator('#btn-board-carousel-next').click();
        await page.waitForFunction(
          (minScroll) => {
            const c = document.getElementById('board-styles-carousel');
            return c && c.scrollLeft > minScroll + 20;
          },
          prevScrollLeft,
          { timeout: 3000 },
        );
        // Wait for scroll animation to settle (scrollLeft unchanged across 120ms)
        await page.waitForFunction(
          () => {
            const c = document.getElementById('board-styles-carousel');
            if (!c) return false;
            const cur = Math.round(c.scrollLeft);
            if (window.__lastCarouselSL === cur) return true;
            window.__lastCarouselSL = cur;
            return false;
          },
          undefined,
          { polling: 120, timeout: 2500 },
        );
        const stepState = await page.evaluate(() => {
          const c = document.getElementById('board-styles-carousel');
          const activeDot = document.querySelector('#board-carousel-controls [aria-current="true"]');
          return {
            scrollLeft: c ? Math.round(c.scrollLeft) : 0,
            activeLabel: activeDot ? activeDot.getAttribute('aria-label') : null,
          };
        });
        assert.ok(
          stepState.scrollLeft > prevScrollLeft + 20,
          `${label}: slide ${targetIdx} must strictly advance scrollLeft (${prevScrollLeft} -> ${stepState.scrollLeft})`,
        );
        assert.equal(
          stepState.activeLabel,
          `View ${expectedSlideNames[targetIdx]}`,
          `${label}: slide ${targetIdx} active dot mismatch (got ${stepState.activeLabel})`,
        );
        prevScrollLeft = stepState.scrollLeft;
      }
      assert.equal(await page.locator('#btn-board-carousel-next').isDisabled(), true, `${label}: Next should disable on last slide`);
      assert.equal(await page.locator('#btn-board-carousel-prev').isDisabled(), false, `${label}: Prev should remain enabled on last slide`);

      // Touch-drag + multi-touch safety on mobile preview
      const touchCheck = await page.evaluate(() => {
        const el = document.querySelector('[data-board-preview="obsidian_glass"]');
        if (!el) return null;
        const rect = el.getBoundingClientRect();
        const before = Number(el.getAttribute('data-yaw'));
        el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 30, pointerType: 'touch', clientX: rect.left + 20, clientY: rect.top + 40 }));
        // Secondary finger down must NOT hijack primary pointer
        el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 31, pointerType: 'touch', clientX: rect.left + 40, clientY: rect.top + 40 }));
        el.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 30, pointerType: 'touch', clientX: rect.left + 110, clientY: rect.top + 40 }));
        const after = Number(el.getAttribute('data-yaw'));
        el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 30, pointerType: 'touch', clientX: rect.left + 110, clientY: rect.top + 40 }));
        return { before, after };
      });
      assert.ok(
        touchCheck && Math.abs(touchCheck.after - touchCheck.before) > 0.25,
        `${label}: touch drag must rotate 3D board even if a second finger touches (${JSON.stringify(touchCheck)})`,
      );

      if (testLifecycle) {
        // Enter game and return to Home to verify clean WebGL disposal & remount with zero errors
        await page.locator('#btn-play-solo').click();
        await page.locator('#btn-start-turn').waitFor({ state: 'visible' });
        await page.locator('#btn-hud-leave').click();
        await page.locator('#board-rewards-section').waitFor({ state: 'visible' });
        await page.waitForTimeout(300);
      }

      assert.deepEqual(errors, [], `${label}: console/page errors: ${errors.join(' | ')}`);
      await ctx.close();
    }
  });

  console.log(`\nMobile UI verification: ${passed} passed, 0 failed.`);
} finally {
  if (browser) await browser.close().catch(() => {});
  server.kill('SIGTERM');
}
