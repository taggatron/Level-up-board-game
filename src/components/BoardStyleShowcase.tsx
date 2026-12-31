import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Lock,
  Palette,
  Rotate3d,
  Star,
} from 'lucide-react';
import {
  BOARD_THEMES,
  getNextLockedBoard,
  isBoardUnlocked,
  type BoardThemeId,
} from '../game/boardThemes';
import { getRuntimeGraphicsProfile } from '../game/graphicsProfile';
import {
  computeCarouselScrollTarget,
  DRAG_THRESHOLD_PX,
  resolveCarouselActiveIndex,
} from '../game/miniBoardOrbit';
import { triggerHapticImpact } from '../native/mobileBridge';
import { MiniBoardStageEngine } from './miniBoardEngine';

export interface BoardStyleShowcaseProps {
  points: number;
  selectedBoard: BoardThemeId;
  onSelectBoardTheme: (boardId: BoardThemeId) => void;
}

const PREVIEW_BACKDROPS: Record<BoardThemeId, string> = {
  sunlit_wood:
    'radial-gradient(ellipse at 50% 42%, #FAF4E8 0%, #E2E9EC 58%, #BFCFD9 100%)',
  classic_wood:
    'radial-gradient(ellipse at 50% 36%, #3D2E1E 0%, #1C232E 52%, #0A0F18 100%)',
  toybox_bright:
    'radial-gradient(ellipse at 50% 42%, #EDF5FE 0%, #C6DEF6 58%, #9EBEE5 100%)',
  obsidian_glass:
    'radial-gradient(ellipse at 50% 45%, #162B3C 0%, #0D1624 55%, #060A12 100%)',
};

interface DragSession {
  pointerId: number;
  lastX: number;
  lastY: number;
  lastTimeMs: number;
  totalMove: number;
}

export function BoardStyleShowcase({
  points,
  selectedBoard,
  onSelectBoardTheme,
}: BoardStyleShowcaseProps) {
  const engineRef = useRef<MiniBoardStageEngine | null>(null);
  const canvasRefs = useRef<Partial<Record<BoardThemeId, HTMLCanvasElement | null>>>({});
  const stageRefs = useRef<Partial<Record<BoardThemeId, HTMLDivElement | null>>>({});
  const cardRefs = useRef<Array<HTMLDivElement | null>>([]);
  const carouselRef = useRef<HTMLDivElement | null>(null);
  const dragSessionsRef = useRef<Partial<Record<BoardThemeId, DragSession>>>({});
  const scrollRafRef = useRef<number | null>(null);

  const [webglReady, setWebglReady] = useState(true);
  const [hasWebglEngine, setHasWebglEngine] = useState(true);
  const [activeCarouselIdx, setActiveCarouselIdx] = useState(() => {
    const idx = BOARD_THEMES.findIndex((b) => b.id === selectedBoard);
    return idx >= 0 ? idx : 0;
  });

  // Initialize single shared WebGL miniature renderer and observe visibility + resize
  useEffect(() => {
    const profile = getRuntimeGraphicsProfile();
    let engine: MiniBoardStageEngine | null = null;
    try {
      engine = new MiniBoardStageEngine(profile, {
        onContextLost: () => setWebglReady(false),
        onContextRestored: () => setWebglReady(true),
      });
      engineRef.current = engine;
      setHasWebglEngine(true);
      setWebglReady(true);
    } catch {
      engineRef.current = null;
      setHasWebglEngine(false);
      setWebglReady(false);
      return;
    }

    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver((entries) => {
            if (!engine) return;
            for (const entry of entries) {
              const id = (entry.target as HTMLElement).dataset.boardPreview as
                | BoardThemeId
                | undefined;
              if (!id) continue;
              const { width, height } = entry.contentRect;
              engine.setSize(id, width, height);
            }
          })
        : null;

    const intersectionObserver =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver(
            (entries) => {
              if (!engine) return;
              for (const entry of entries) {
                const id = (entry.target as HTMLElement).dataset.boardPreview as
                  | BoardThemeId
                  | undefined;
                if (!id) continue;
                engine.setVisibility(id, entry.isIntersecting);
              }
            },
            { threshold: 0.05 },
          )
        : null;

    for (const def of BOARD_THEMES) {
      const stageEl = stageRefs.current[def.id];
      const canvasEl = canvasRefs.current[def.id] ?? null;
      if (stageEl) {
        resizeObserver?.observe(stageEl);
        intersectionObserver?.observe(stageEl);
      }
      engine.registerCanvas(def.id, canvasEl, (yaw, pitch) => {
        const el = stageRefs.current[def.id];
        if (el) {
          el.dataset.yaw = yaw.toFixed(3);
          el.dataset.pitch = pitch.toFixed(3);
        }
      });
    }

    return () => {
      resizeObserver?.disconnect();
      intersectionObserver?.disconnect();
      engine?.dispose();
      engineRef.current = null;
    };
  }, []);

  const getCardMetric = (el: HTMLDivElement, card: HTMLDivElement) => ({
    offsetLeft:
      card.offsetParent === el ? card.offsetLeft : card.offsetLeft - el.offsetLeft,
    offsetWidth: card.offsetWidth,
  });

  // Sync horizontal carousel active dot with scroll position on narrow/mobile screens
  const syncCarouselIndex = useCallback(() => {
    const el = carouselRef.current;
    if (!el) return;
    if (el.scrollWidth - el.clientWidth <= 4) return;
    const metrics = cardRefs.current.map((card) =>
      card ? getCardMetric(el, card) : { offsetLeft: 0, offsetWidth: 0 },
    );
    setActiveCarouselIdx(
      resolveCarouselActiveIndex(metrics, el.scrollLeft, el.clientWidth, el.scrollWidth),
    );
  }, []);

  const handleCarouselScroll = useCallback(() => {
    if (scrollRafRef.current !== null) return;
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = null;
      syncCarouselIndex();
    });
  }, [syncCarouselIndex]);

  useEffect(() => {
    return () => {
      if (scrollRafRef.current !== null) {
        cancelAnimationFrame(scrollRafRef.current);
      }
    };
  }, []);

  const scrollToCard = useCallback((index: number) => {
    const clamped = Math.max(0, Math.min(BOARD_THEMES.length - 1, index));
    setActiveCarouselIdx(clamped);
    const el = carouselRef.current;
    const card = cardRefs.current[clamped];
    if (!el || !card) return;
    if (el.scrollWidth - el.clientWidth <= 2) return;
    const targetLeft = computeCarouselScrollTarget(
      getCardMetric(el, card),
      el.clientWidth,
      el.scrollWidth,
    );
    const reduced = getRuntimeGraphicsProfile().reducedMotion;
    el.scrollTo({ left: targetLeft, behavior: reduced ? 'instant' : 'smooth' });
  }, []);

  // Scroll the horizontal carousel on initial mount if user already has a later board selected
  useEffect(() => {
    const idx = BOARD_THEMES.findIndex((b) => b.id === selectedBoard);
    if (idx <= 0) return;
    const el = carouselRef.current;
    const card = cardRefs.current[idx];
    if (!el || !card) return;
    if (el.scrollWidth - el.clientWidth <= 2) return;
    const targetLeft = computeCarouselScrollTarget(
      getCardMetric(el, card),
      el.clientWidth,
      el.scrollWidth,
    );
    el.scrollTo({ left: targetLeft, behavior: 'instant' });
    setActiveCarouselIdx(idx);
    // Intentionally run once on mount so clicking a card does not fight manual scrolling
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSelect = useCallback(
    (boardId: BoardThemeId, unlocked: boolean) => {
      if (!unlocked) return;
      triggerHapticImpact('light');
      onSelectBoardTheme(boardId);
    },
    [onSelectBoardTheme],
  );

  const handlePreviewPointerDown = (
    boardId: BoardThemeId,
    e: React.PointerEvent<HTMLDivElement>,
  ) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    // Ignore secondary touches while a primary pointer drag is already active
    if (dragSessionsRef.current[boardId]) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Synthetic test events may not have an active pointer id
    }
    dragSessionsRef.current[boardId] = {
      pointerId: e.pointerId,
      lastX: e.clientX,
      lastY: e.clientY,
      lastTimeMs: performance.now(),
      totalMove: 0,
    };
    engineRef.current?.beginDrag(boardId);
  };

  const handlePreviewPointerMove = (
    boardId: BoardThemeId,
    e: React.PointerEvent<HTMLDivElement>,
  ) => {
    const session = dragSessionsRef.current[boardId];
    if (!session || session.pointerId !== e.pointerId) return;
    const now = performance.now();
    const dx = e.clientX - session.lastX;
    const dy = e.clientY - session.lastY;
    const dtSec = (now - session.lastTimeMs) / 1000;
    session.lastX = e.clientX;
    session.lastY = e.clientY;
    session.lastTimeMs = now;
    session.totalMove += Math.hypot(dx, dy);
    engineRef.current?.drag(boardId, dx, dy, dtSec);
  };

  const finishPreviewDrag = (
    boardId: BoardThemeId,
    unlocked: boolean,
    e: React.PointerEvent<HTMLDivElement>,
    allowTapSelect: boolean,
  ) => {
    const session = dragSessionsRef.current[boardId];
    if (!session || session.pointerId !== e.pointerId) return;
    const totalMove = session.totalMove;
    delete dragSessionsRef.current[boardId];
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
    engineRef.current?.endDrag(boardId);
    if (allowTapSelect && totalMove < DRAG_THRESHOLD_PX && unlocked) {
      handleSelect(boardId, unlocked);
    }
  };

  const handlePreviewKeyDown = (
    boardId: BoardThemeId,
    unlocked: boolean,
    e: React.KeyboardEvent<HTMLDivElement>,
  ) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      engineRef.current?.nudge(boardId, -0.32, 0);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      engineRef.current?.nudge(boardId, 0.32, 0);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      engineRef.current?.nudge(boardId, 0, 0.16);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      engineRef.current?.nudge(boardId, 0, -0.16);
    } else if (e.key === 'Home' || e.key === 'r' || e.key === 'R') {
      e.preventDefault();
      engineRef.current?.resetAngle(boardId);
    } else if ((e.key === 'Enter' || e.key === ' ') && unlocked) {
      e.preventDefault();
      handleSelect(boardId, unlocked);
    }
  };

  const nextLocked = getNextLockedBoard(points);
  const progressPct = nextLocked
    ? Math.min(100, Math.round((points / nextLocked.unlockPoints) * 100))
    : 100;

  return (
    <section
      id="board-rewards-section"
      className="bg-white rounded-3xl border-4 border-[#2C3E50] p-4 sm:p-5 shadow-[5px_5px_0px_#FFE66D] min-w-0"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2 min-w-0">
          <Palette className="w-4 h-4 text-[#4ECDC4] shrink-0" />
          <h3 className="font-display text-base sm:text-lg font-bold text-[#2C3E50] truncate">
            3D Board Styles &amp; Rewards
          </h3>
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#FFE66D]/50 border-2 border-[#2C3E50] text-[11px] font-black text-[#2C3E50]">
            <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-600" />
            <span>{points} pts</span>
          </span>
          <span className="text-[11px] font-bold text-slate-500 hidden sm:inline">
            {nextLocked
              ? `${nextLocked.unlockPoints - points} pts to ${nextLocked.name}`
              : 'All 4 Boards Unlocked!'}
          </span>
        </div>
      </div>

      <div className="w-full h-2 rounded-full bg-slate-100 border border-slate-200 overflow-hidden mb-3.5">
        <div
          className="h-full bg-gradient-to-r from-[#4ECDC4] to-[#FFE66D] transition-all duration-500"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      {/* Horizontal snap-carousel on narrow/mobile screens (< lg), 4-column showcase grid on desktop (lg+) */}
      <div
        ref={carouselRef}
        id="board-styles-carousel"
        onScroll={handleCarouselScroll}
        className="board-carousel-track relative flex lg:grid lg:grid-cols-4 gap-3 overflow-x-auto lg:overflow-visible snap-x snap-mandatory motion-safe:scroll-smooth pt-1 pb-1.5 px-0.5"
      >
        {BOARD_THEMES.map((def, idx) => {
          const unlocked = isBoardUnlocked(def.id, points);
          const active = selectedBoard === def.id;

          return (
            <div
              key={def.id}
              ref={(el) => {
                cardRefs.current[idx] = el;
              }}
              data-board-card={def.id}
              className={`shrink-0 w-[82%] min-w-[204px] max-w-[276px] sm:w-[300px] sm:max-w-[300px] md:w-[328px] md:max-w-[328px] lg:w-auto lg:min-w-0 lg:max-w-none snap-center rounded-2xl border-2 p-2.5 transition-all flex flex-col gap-2 ${
                active
                  ? 'bg-[#FFE66D]/30 border-[#2C3E50] shadow-[3px_3px_0px_#2C3E50] -translate-y-0.5'
                  : unlocked
                    ? 'bg-[#FFF9F2] border-slate-200 hover:border-[#2C3E50]/60'
                    : 'bg-slate-50 border-slate-200'
              }`}
            >
              {/* Interactive Rotatable 3D Miniature Board Preview (always inspectable, even when locked!) */}
              <div
                ref={(el) => {
                  stageRefs.current[def.id] = el;
                }}
                data-board-preview={def.id}
                role="application"
                tabIndex={0}
                title={`Drag to rotate ${def.name} in 3D`}
                aria-label={`Interactive 3D preview of ${def.name}. Drag or use arrow keys to rotate.`}
                onPointerDown={(e) => handlePreviewPointerDown(def.id, e)}
                onPointerMove={(e) => handlePreviewPointerMove(def.id, e)}
                onPointerUp={(e) => finishPreviewDrag(def.id, unlocked, e, true)}
                onPointerCancel={(e) => finishPreviewDrag(def.id, unlocked, e, false)}
                onKeyDown={(e) => handlePreviewKeyDown(def.id, unlocked, e)}
                className="w-full h-32 sm:h-36 lg:h-32 rounded-xl border border-[#2C3E50]/20 relative overflow-hidden flex items-center justify-center select-none cursor-grab active:cursor-grabbing focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4ECDC4]"
                style={{
                  background: PREVIEW_BACKDROPS[def.id],
                  touchAction: 'pan-y',
                }}
              >
                {hasWebglEngine && (
                  <canvas
                    ref={(el) => {
                      canvasRefs.current[def.id] = el;
                    }}
                    className={`w-full h-full pointer-events-none ${webglReady ? 'block' : 'hidden'}`}
                    aria-hidden="true"
                  />
                )}
                {!webglReady && (
                  <div
                    data-board-fallback={def.id}
                    className="w-16 h-7 rounded-md border border-white/40 shadow-md -rotate-6 flex items-center justify-center"
                    style={{ backgroundColor: def.swatchSurface }}
                  >
                    <span
                      className="w-4 h-4 rounded-sm"
                      style={{ backgroundColor: def.swatchAccent }}
                    />
                  </div>
                )}

                <span
                  className={`pointer-events-none absolute top-1.5 left-1.5 inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[9px] font-black tracking-wide backdrop-blur-sm border ${
                    def.isLight
                      ? 'bg-white/80 text-[#2C3E50] border-[#2C3E50]/15'
                      : 'bg-[#0B1220]/75 text-white/90 border-white/15'
                  }`}
                >
                  <Rotate3d className="w-2.5 h-2.5 shrink-0" />
                  <span>Spin 3D</span>
                </span>

                {!unlocked && (
                  <span className="pointer-events-none absolute top-1.5 right-1.5 inline-flex items-center gap-0.5 rounded-full bg-[#2C3E50]/85 text-white px-2 py-0.5 text-[9px] font-black shadow-sm">
                    <Lock className="w-2.5 h-2.5" />
                    {def.unlockPoints}
                  </span>
                )}
              </div>

              {/* Card Details & Selection Button (touch-action: pan-x pan-y allows easy carousel swiping here!) */}
              <button
                id={`btn-board-${def.id}`}
                type="button"
                disabled={!unlocked}
                onClick={() => handleSelect(def.id, unlocked)}
                className={`w-full text-left flex flex-col gap-1.5 rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4ECDC4] ${
                  unlocked ? 'cursor-pointer' : 'opacity-70 cursor-not-allowed'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-black text-xs text-[#2C3E50] truncate">
                      {def.name}
                    </span>
                    {active && <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />}
                  </div>
                  <p className="text-[10px] text-slate-600 font-medium line-clamp-1 mt-0.5">
                    {def.subtitle}
                  </p>
                </div>
                <span
                  className={`text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full w-fit ${
                    active
                      ? 'bg-[#2C3E50] text-[#FFE66D]'
                      : unlocked
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-slate-200 text-slate-600'
                  }`}
                >
                  {active ? 'Active' : unlocked ? 'Unlocked' : `${def.unlockPoints} pts`}
                </span>
              </button>
            </div>
          );
        })}
      </div>

      {/* Narrow / Mobile Carousel Controls */}
      <div
        id="board-carousel-controls"
        className="flex lg:hidden items-center justify-between gap-2 mt-2"
      >
        <button
          id="btn-board-carousel-prev"
          type="button"
          aria-label="Previous board style"
          disabled={activeCarouselIdx <= 0}
          onClick={() => {
            triggerHapticImpact('light');
            scrollToCard(activeCarouselIdx - 1);
          }}
          className="w-8 h-8 rounded-full border-2 border-[#2C3E50] bg-[#FFF9F2] hover:bg-[#FFE66D]/60 disabled:opacity-35 disabled:cursor-not-allowed flex items-center justify-center text-[#2C3E50] transition-colors"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>

        <div className="flex items-center gap-1.5" role="group" aria-label="Board style slides">
          {BOARD_THEMES.map((def, idx) => {
            const isCurrent = activeCarouselIdx === idx;
            return (
              <button
                key={def.id}
                type="button"
                aria-label={`View ${def.name}`}
                aria-current={isCurrent ? 'true' : undefined}
                onClick={() => {
                  triggerHapticImpact('light');
                  scrollToCard(idx);
                }}
                className={`h-2 rounded-full transition-all ${
                  isCurrent ? 'w-6 bg-[#2C3E50]' : 'w-2 bg-slate-300 hover:bg-slate-400'
                }`}
              />
            );
          })}
        </div>

        <button
          id="btn-board-carousel-next"
          type="button"
          aria-label="Next board style"
          disabled={activeCarouselIdx >= BOARD_THEMES.length - 1}
          onClick={() => {
            triggerHapticImpact('light');
            scrollToCard(activeCarouselIdx + 1);
          }}
          className="w-8 h-8 rounded-full border-2 border-[#2C3E50] bg-[#FFF9F2] hover:bg-[#FFE66D]/60 disabled:opacity-35 disabled:cursor-not-allowed flex items-center justify-center text-[#2C3E50] transition-colors"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>
    </section>
  );
}
