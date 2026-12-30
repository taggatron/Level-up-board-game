import { useEffect, useRef } from 'react';
import * as T from 'three';
import { getRuntimeGraphicsProfile } from '../game/graphicsProfile';
import { createSpaceEnvironment, type SpacePaletteKey } from './spaceBackground';

export function SpaceBackdrop({
  palette = 'atlas',
  reduced = false,
}: {
  palette?: SpacePaletteKey;
  reduced?: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let renderer: T.WebGLRenderer | null = null;
    let space: ReturnType<typeof createSpaceEnvironment> | null = null;
    let raf = 0;
    let observer: ResizeObserver | null = null;
    let titleObserver: MutationObserver | null = null;
    let contextLost = false;
    let disposed = false;

    const start = requestAnimationFrame(() => {
      if (disposed) return;
      try {
        const profile = getRuntimeGraphicsProfile();
        renderer = new T.WebGLRenderer({
          canvas,
          antialias: false,
          alpha: false,
          powerPreference: 'low-power',
        });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, profile.dpr[1], 1.5));
        renderer.toneMapping = T.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.05;
        renderer.outputColorSpace = T.SRGBColorSpace;

        const scene = new T.Scene();
        const baseCamPos = new T.Vector3(0, 0.4, 8.5);
        const lookTarget = new T.Vector3(0, 0, -10);
        const camera = new T.PerspectiveCamera(46, 1, 0.1, 140);
        camera.position.copy(baseCamPos);
        camera.lookAt(lookTarget);

        const camFwd = lookTarget.clone().sub(baseCamPos).normalize();
        const camRight = new T.Vector3().crossVectors(camFwd, T.Object3D.DEFAULT_UP).normalize();
        const camUp = new T.Vector3().crossVectors(camRight, camFwd).normalize();
        const tanHalfFov = Math.tan(T.MathUtils.degToRad(camera.fov * 0.5));
        const lookDist = baseCamPos.distanceTo(lookTarget);
        const planetDist = 34.5;

        const worldAtNdc = (ndcX: number, ndcY: number, dist: number, aspect: number) => {
          const halfH = dist * tanHalfFov;
          const halfW = halfH * aspect;
          return baseCamPos
            .clone()
            .addScaledVector(camFwd, dist)
            .addScaledVector(camRight, ndcX * halfW)
            .addScaledVector(camUp, ndcY * halfH);
        };

        const pxToNdcX = (px: number, w: number) => (px / w) * 2 - 1;
        const pxToNdcY = (py: number, h: number) => 1 - (py / h) * 2;

        const measureTextRect = (el: HTMLElement | null, scrollTop: number) => {
          if (!el) return null;
          const range = document.createRange();
          range.selectNodeContents(el);
          const rect = range.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) return null;
          return {
            left: rect.left,
            right: rect.right,
            top: rect.top + scrollTop,
            bottom: rect.bottom + scrollTop,
          };
        };

        const measureBoxRect = (el: HTMLElement | null, scrollTop: number) => {
          if (!el) return null;
          const rect = el.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) return null;
          return {
            left: rect.left,
            right: rect.right,
            top: rect.top + scrollTop,
            bottom: rect.bottom + scrollTop,
          };
        };

        space = createSpaceEnvironment(palette, profile.tier, {
          showPlanet: true,
        });
        scene.add(space.root);

        // Conservative projected half-extents (world units at scale = 1) covering
        // sphere (r = 1.95), outer ring glow (r ≈ 4.0) across all Y-rotations, and moon (r = 0.92).
        const RING_HALF_W_UNIT = 4.1;
        const RING_HALF_H_UNIT = 2.35;
        const MOON_RADIUS_UNIT = 1.02;

        let swayScaleX = 1;
        let swayScaleY = 1;

        const placeCelestials = (w: number, h: number) => {
          if (!space) return;
          const aspect = w / h;
          const portraitBlend = T.MathUtils.clamp((1.15 - aspect) / 0.65, 0, 1);
          const ultraWideBlend = T.MathUtils.clamp((aspect - 1.85) / 0.35, 0, 1);
          const shortLandBlend = aspect >= 1.15 ? T.MathUtils.clamp((520 - h) / 145, 0, 1) : 0;

          // Keep apparent camera drift proportional on narrow/compact screens so peak sway
          // stays clear of viewport edges and nearby UI while remaining lush on desktop.
          swayScaleX = T.MathUtils.clamp(aspect / 1.15, 0.32, 1);
          swayScaleY = T.MathUtils.clamp(Math.min(aspect / 1.15, h / 780), 0.35, 1);

          const pxPerUnit = (h * 0.5) / (planetDist * tanHalfFov);
          const swayGain = Math.max(0, planetDist / lookDist - 1);
          const swayPadX = 0.55 * swayScaleX * swayGain * pxPerUnit + 3;
          const swayPadY = 0.25 * swayScaleY * swayGain * pxPerUnit + 3;

          // Exact aspect-aware baseline NDC targets
          let planetNdcX = T.MathUtils.lerp(-0.68, -0.60, portraitBlend) - shortLandBlend * 0.08;
          let planetNdcY =
            T.MathUtils.lerp(0.54, 0.68, portraitBlend) -
            ultraWideBlend * 0.04 -
            shortLandBlend * 0.06;
          let moonNdcX = T.MathUtils.lerp(0.70, 0.68, portraitBlend) + shortLandBlend * 0.08;
          let moonNdcY =
            T.MathUtils.lerp(0.48, 0.66, portraitBlend) -
            ultraWideBlend * 0.02 -
            shortLandBlend * 0.02;
          let scale = T.MathUtils.lerp(1.0, 0.44, portraitBlend) * (1 - shortLandBlend * 0.28);
          let moonDist = T.MathUtils.lerp(36.5, 29.0, portraitBlend);

          const host = canvas.parentElement;
          const scrollTop = host ? host.scrollTop : 0;
          const headerRect = measureBoxRect(
            host?.querySelector<HTMLElement>(':scope > .sa-header') ?? null,
            scrollTop,
          );
          const headerBottom = headerRect ? headerRect.bottom : 0;
          const atlasEl = host?.querySelector<HTMLElement>(':scope > .sa-atlas-select') ?? null;

          if (atlasEl) {
            const h1Rect = measureTextRect(atlasEl.querySelector<HTMLElement>('.sa-title h1'), scrollTop);
            const pRect = measureTextRect(atlasEl.querySelector<HTMLElement>('.sa-title p'), scrollTop);
            const switchRect = measureBoxRect(
              atlasEl.querySelector<HTMLElement>('.sa-mode-switch'),
              scrollTop,
            );
            const islandsRect = measureBoxRect(
              atlasEl.querySelector<HTMLElement>('.sa-islands'),
              scrollTop,
            );

            const edgePad = Math.max(8, w * 0.015);
            const uiPad = 8;
            const upperBound = headerBottom + uiPad;
            const lowerBound = (islandsRect?.top ?? h * 0.55) - uiPad;
            const skyAboveH1 = h1Rect ? h1Rect.top - uiPad - upperBound : 0;

            const leftCandidates = [h1Rect?.left, pRect?.left, switchRect?.left].filter(
              (v): v is number => v !== undefined,
            );
            const rightCandidates = [h1Rect?.right, pRect?.right, switchRect?.right].filter(
              (v): v is number => v !== undefined,
            );
            const centerLeft = leftCandidates.length ? Math.min(...leftCandidates) : w * 0.25;
            const centerRight = rightCandidates.length ? Math.max(...rightCandidates) : w * 0.75;
            const leftWing = centerLeft - edgePad - uiPad;
            const rightWing = w - centerRight - edgePad - uiPad;
            const hasWideWings = leftWing >= 115 && rightWing >= 115;

            if (hasWideWings) {
              // Desktop, tablet, and landscape mobile: open upper-left & upper-right sky wings
              const clearsH1Vertically =
                h1Rect !== null &&
                aspect < 1.15 &&
                skyAboveH1 >= 2 * RING_HALF_H_UNIT * scale * pxPerUnit + swayPadY * 2;
              const effectiveLower = clearsH1Vertically ? h1Rect.top - uiPad : lowerBound;
              const effectiveLeftLimit = clearsH1Vertically ? w * 0.45 : centerLeft - uiPad;
              const effectiveRightLimit = clearsH1Vertically ? w * 0.55 : centerRight + uiPad;

              const availH = Math.max(40, effectiveLower - upperBound - swayPadY * 2);
              const availLeftW = Math.max(40, effectiveLeftLimit - edgePad - swayPadX * 2);

              const maxScaleByWing = Math.min(
                availLeftW / (2 * RING_HALF_W_UNIT * pxPerUnit),
                availH / (2 * RING_HALF_H_UNIT * pxPerUnit),
              );
              scale = T.MathUtils.clamp(Math.min(scale, maxScaleByWing), 0.36, 1.0);

              const ringHalfW = RING_HALF_W_UNIT * scale * pxPerUnit;
              const ringHalfH = RING_HALF_H_UNIT * scale * pxPerUnit;
              const pMinX = edgePad + ringHalfW + swayPadX;
              const pMaxX = Math.max(pMinX, effectiveLeftLimit - ringHalfW - swayPadX);
              const pMinY = upperBound + ringHalfH + swayPadY;
              const pMaxY = Math.max(pMinY, effectiveLower - ringHalfH - swayPadY);

              const desiredPx = (planetNdcX * 0.5 + 0.5) * w;
              const desiredPy = (-planetNdcY * 0.5 + 0.5) * h;
              planetNdcX = pxToNdcX(T.MathUtils.clamp(desiredPx, pMinX, pMaxX), w);
              planetNdcY = pxToNdcY(T.MathUtils.clamp(desiredPy, pMinY, pMaxY), h);

              const moonPxPerUnit = (h * 0.5) / (moonDist * tanHalfFov);
              const moonR = MOON_RADIUS_UNIT * scale * moonPxPerUnit;
              const mMinX = effectiveRightLimit + moonR + swayPadX;
              const mMaxX = Math.max(mMinX, w - edgePad - moonR - swayPadX);
              const mMinY = upperBound + moonR + swayPadY;
              const mMaxY = Math.max(mMinY, effectiveLower - moonR - swayPadY);

              const desiredMx = (moonNdcX * 0.5 + 0.5) * w;
              const desiredMy = (-moonNdcY * 0.5 + 0.5) * h;
              moonNdcX = pxToNdcX(T.MathUtils.clamp(desiredMx, mMinX, mMaxX), w);
              moonNdcY = pxToNdcY(T.MathUtils.clamp(desiredMy, mMinY, mMaxY), h);
            } else {
              // Portrait mobile: check open sky band between header and h1 first
              const h1Top = h1Rect?.top ?? switchRect?.top ?? h * 0.2;
              const skyTop = headerBottom + 6;
              const skyBot = h1Top - 6;
              const skyBandH = skyBot - skyTop;

              if (skyBandH >= 40) {
                const availH = Math.max(20, skyBandH - swayPadY * 2);
                const maxScaleY = availH / (2 * RING_HALF_H_UNIT * pxPerUnit);
                const maxScaleX = Math.max(24, w * 0.36 - swayPadX * 2) / (2 * RING_HALF_W_UNIT * pxPerUnit);
                scale = T.MathUtils.clamp(Math.min(scale, maxScaleY, maxScaleX), 0.22, 0.52);

                const ringHalfW = RING_HALF_W_UNIT * scale * pxPerUnit;
                const ringHalfH = RING_HALF_H_UNIT * scale * pxPerUnit;
                const bandMidY = (skyTop + skyBot) * 0.5;

                const pMinX = edgePad + ringHalfW + swayPadX;
                const pMaxX = Math.max(pMinX, w * 0.42 - ringHalfW);
                const planetPx = T.MathUtils.clamp(w * 0.20, pMinX, pMaxX);
                const planetPy = T.MathUtils.clamp(
                  bandMidY,
                  skyTop + ringHalfH + swayPadY,
                  Math.max(skyTop + ringHalfH + swayPadY, skyBot - ringHalfH - swayPadY),
                );
                planetNdcX = pxToNdcX(planetPx, w);
                planetNdcY = pxToNdcY(planetPy, h);

                // Keep crescent moon crisp and balanced while staying strictly inside the sky band
                moonDist = T.MathUtils.clamp(scale / 0.0145, 22, 33);
                const minMoonDistForBand =
                  (MOON_RADIUS_UNIT * scale * h) /
                  (tanHalfFov * Math.max(16, skyBandH - swayPadY * 2));
                moonDist = Math.max(moonDist, minMoonDistForBand);
                const moonR = MOON_RADIUS_UNIT * scale * ((h * 0.5) / (moonDist * tanHalfFov));

                const mMaxX = w - edgePad - moonR - swayPadX;
                const mMinX = Math.min(mMaxX, w * 0.62 + moonR);
                const moonPx = T.MathUtils.clamp(w * 0.84, mMinX, mMaxX);
                const moonMinY = skyTop + moonR + swayPadY;
                const moonMaxY = Math.max(moonMinY, skyBot - moonR - swayPadY);
                const moonPy = T.MathUtils.clamp(bandMidY + skyBandH * 0.08, moonMinY, moonMaxY);
                moonNdcX = pxToNdcX(moonPx, w);
                moonNdcY = pxToNdcY(moonPy, h);
              } else if (h1Rect && pRect && switchRect) {
                // Compact short portrait (e.g. 375x667 iPhone SE, 360x640 Android, 480x640):
                // h1 sits immediately below the header, so pick the larger of the open left/right
                // sky pockets flanking either h1 (when subtitle is 1 line) or p (when 2 lines).
                const candidates = [
                  {
                    top: headerBottom + 4,
                    bot: pRect.top - 4,
                    leftEdge: h1Rect.left - 6,
                    rightEdge: h1Rect.right + 6,
                  },
                  {
                    top: h1Rect.bottom + 5,
                    bot: switchRect.top - 5,
                    leftEdge: pRect.left - 6,
                    rightEdge: pRect.right + 6,
                  },
                ];
                let best = candidates[1];
                let bestScore = -1;
                for (const c of candidates) {
                  const pH = c.bot - c.top - swayPadY * 2;
                  const lW = c.leftEdge - edgePad - swayPadX * 2;
                  const rW = w - edgePad - c.rightEdge - swayPadX * 2;
                  const score = Math.min(
                    lW / (2 * RING_HALF_W_UNIT * pxPerUnit),
                    rW / (2 * MOON_RADIUS_UNIT * pxPerUnit),
                    pH / (2 * RING_HALF_H_UNIT * pxPerUnit),
                  );
                  if (score > bestScore) {
                    bestScore = score;
                    best = c;
                  }
                }

                const pocketH = Math.max(20, best.bot - best.top);
                const pocketMidY = (best.top + best.bot) * 0.5;
                const leftAvailW = Math.max(20, best.leftEdge - edgePad - swayPadX * 2);
                const rightAvailW = Math.max(20, w - best.rightEdge - edgePad - swayPadX * 2);
                const availH = Math.max(16, pocketH - swayPadY * 2);

                const maxScale = Math.min(
                  leftAvailW / (2 * RING_HALF_W_UNIT * pxPerUnit),
                  availH / (2 * RING_HALF_H_UNIT * pxPerUnit),
                );
                scale = T.MathUtils.clamp(maxScale, 0.18, 0.42);

                const ringHalfW = RING_HALF_W_UNIT * scale * pxPerUnit;
                const planetPx = T.MathUtils.clamp(
                  (edgePad + best.leftEdge) * 0.5,
                  edgePad + ringHalfW + swayPadX,
                  Math.max(edgePad + ringHalfW + swayPadX, best.leftEdge - ringHalfW - swayPadX),
                );
                planetNdcX = pxToNdcX(planetPx, w);
                planetNdcY = pxToNdcY(pocketMidY, h);

                const maxMoonR = Math.max(6, Math.min(rightAvailW * 0.42, availH * 0.42));
                const minMoonDist = (MOON_RADIUS_UNIT * scale * (h * 0.5)) / (maxMoonR * tanHalfFov);
                moonDist = T.MathUtils.clamp(Math.max(22, minMoonDist), 22, 36);
                const moonR = MOON_RADIUS_UNIT * scale * ((h * 0.5) / (moonDist * tanHalfFov));
                const moonPx = T.MathUtils.clamp(
                  (best.rightEdge + (w - edgePad)) * 0.5,
                  best.rightEdge + moonR + swayPadX,
                  Math.max(best.rightEdge + moonR + swayPadX, w - edgePad - moonR - swayPadX),
                );
                moonNdcX = pxToNdcX(moonPx, w);
                moonNdcY = pxToNdcY(pocketMidY, h);
              }
            }
          } else if (headerBottom > 0) {
            // Secondary backdrops (OnlineRace lobby, Practice): ensure notched headers stay clear
            const ringHalfH = RING_HALF_H_UNIT * scale * pxPerUnit;
            const minPy = headerBottom + 8 + ringHalfH + swayPadY;
            const currentPy = (-planetNdcY * 0.5 + 0.5) * h;
            if (currentPy < minPy) {
              planetNdcY = pxToNdcY(minPy, h);
            }
            const moonR = MOON_RADIUS_UNIT * scale * ((h * 0.5) / (moonDist * tanHalfFov));
            const minMy = headerBottom + 8 + moonR + swayPadY;
            const currentMy = (-moonNdcY * 0.5 + 0.5) * h;
            if (currentMy < minMy) {
              moonNdcY = pxToNdcY(minMy, h);
            }
          }

          const planetPos = worldAtNdc(planetNdcX, planetNdcY, planetDist, aspect);
          const moonPos = worldAtNdc(moonNdcX, moonNdcY, moonDist, aspect);
          space.setCelestialPositions(planetPos, moonPos, scale);
        };

        const updateCamera = (t: number) => {
          camera.position.x = Math.sin(t * 0.09) * 0.55 * swayScaleX;
          camera.position.y = 0.4 + Math.sin(t * 0.07) * 0.25 * swayScaleY;
          camera.lookAt(lookTarget);
        };

        let initialized = false;
        const resize = () => {
          if (!renderer || disposed) return;
          const w = Math.max(1, canvas.clientWidth || window.innerWidth);
          const h = Math.max(1, canvas.clientHeight || window.innerHeight);
          renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, profile.dpr[1], 1.5));
          renderer.setSize(w, h, false);
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
          placeCelestials(w, h);
          if (initialized && reduced && !contextLost && space) {
            updateCamera(0);
            space.update(0, true, camera.aspect);
            renderer.render(scene, camera);
          }
        };
        resize();
        observer = new ResizeObserver(resize);
        observer.observe(canvas);
        const host = canvas.parentElement;
        const headerEl = host?.querySelector<HTMLElement>(':scope > .sa-header') ?? null;
        if (headerEl) observer.observe(headerEl);
        const atlasEl = host?.querySelector<HTMLElement>(':scope > .sa-atlas-select') ?? null;
        if (atlasEl) {
          observer.observe(atlasEl);
          const titleEl = atlasEl.querySelector<HTMLElement>('.sa-title');
          if (titleEl) {
            titleObserver = new MutationObserver(resize);
            titleObserver.observe(titleEl, { childList: true, characterData: true, subtree: true });
          }
        }
        void document.fonts?.ready.then(() => {
          if (!disposed) resize();
        });

        space.setPrewarm(true);
        try {
          renderer.compile(scene, camera);
        } catch {
          // Non-fatal on restricted drivers
        }
        space.setPrewarm(false);
        initialized = true;

        const onLost = (e: Event) => {
          e.preventDefault();
          contextLost = true;
        };
        const onRestored = () => {
          contextLost = false;
          if (initialized && reduced && renderer && space) {
            updateCamera(0);
            space.update(0, true, camera.aspect);
            renderer.render(scene, camera);
          }
        };
        canvas.addEventListener('webglcontextlost', onLost);
        canvas.addEventListener('webglcontextrestored', onRestored);

        let lastTime = -Infinity;
        const minInterval = profile.tier === 'low' ? 33 : 16;
        const renderLoop = (now: number) => {
          raf = requestAnimationFrame(renderLoop);
          if (document.hidden || contextLost || !renderer || !space) return;
          if (now - lastTime < minInterval) return;
          lastTime = now;
          const t = reduced ? 0 : now * 0.001;
          updateCamera(t);
          space.update(t, reduced, camera.aspect);
          renderer.render(scene, camera);
          if (reduced) cancelAnimationFrame(raf);
        };
        raf = requestAnimationFrame(renderLoop);

        // Attach listener cleanup via closure
        const prevDispose = space.dispose;
        space.dispose = () => {
          canvas.removeEventListener('webglcontextlost', onLost);
          canvas.removeEventListener('webglcontextrestored', onRestored);
          prevDispose();
        };
      } catch {
        // Fallback smoothly to deep-space CSS backdrop
      }
    });

    return () => {
      disposed = true;
      cancelAnimationFrame(start);
      cancelAnimationFrame(raf);
      observer?.disconnect();
      titleObserver?.disconnect();
      space?.dispose();
      renderer?.dispose();
    };
  }, [palette, reduced]);

  return <canvas ref={canvasRef} className="sa-space-canvas" aria-hidden="true" />;
}
