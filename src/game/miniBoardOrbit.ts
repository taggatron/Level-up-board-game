export const DEFAULT_PREVIEW_YAW = 0.44;
export const DEFAULT_PREVIEW_PITCH = 0.54;
export const MIN_PREVIEW_PITCH = 0.24;
export const MAX_PREVIEW_PITCH = 1.18;
export const IDLE_DRIFT_SPEED = 0.16;
export const IDLE_RESUME_DELAY = 1.8;
export const DRAG_THRESHOLD_PX = 6;
export const ORBIT_YAW_SENSITIVITY = 0.0115;
export const ORBIT_PITCH_SENSITIVITY = 0.0085;

const INITIAL_YAW_OFFSETS = [-0.06, 0.04, -0.03, 0.07] as const;

export interface PreviewOrbitState {
  yaw: number;
  pitch: number;
  velYaw: number;
  velPitch: number;
  isDragging: boolean;
  idlePauseRemaining: number;
}

export function createInitialOrbitState(indexOffset = 0): PreviewOrbitState {
  const safeIdx =
    Number.isFinite(indexOffset) && indexOffset >= 0
      ? Math.floor(indexOffset) % INITIAL_YAW_OFFSETS.length
      : 0;
  return {
    yaw: normalizePreviewYaw(DEFAULT_PREVIEW_YAW + INITIAL_YAW_OFFSETS[safeIdx]),
    pitch: DEFAULT_PREVIEW_PITCH,
    velYaw: 0,
    velPitch: 0,
    isDragging: false,
    idlePauseRemaining: 0,
  };
}

export function clampPreviewPitch(pitch: number): number {
  if (!Number.isFinite(pitch)) return DEFAULT_PREVIEW_PITCH;
  return Math.max(MIN_PREVIEW_PITCH, Math.min(MAX_PREVIEW_PITCH, pitch));
}

export function normalizePreviewYaw(yaw: number): number {
  if (!Number.isFinite(yaw)) return DEFAULT_PREVIEW_YAW;
  let wrapped = (yaw + Math.PI) % (Math.PI * 2);
  if (wrapped < 0) wrapped += Math.PI * 2;
  return wrapped - Math.PI;
}

/**
 * Computes a framing distance so the full 6x6 tiered tabletop board (diagonal ~8.9 units,
 * stacked height ~1.9 units) fills the miniature viewport generously without clipping
 * any corner at any 360-degree yaw angle or aspect ratio.
 */
export function computePreviewCameraDistance(aspect: number, fovDeg = 34): number {
  const safeAspect = Number.isFinite(aspect) && aspect > 0.2 ? aspect : 1.6;
  const safeFov = Number.isFinite(fovDeg) && fovDeg > 10 && fovDeg < 120 ? fovDeg : 34;
  const halfTan = Math.tan(((safeFov * Math.PI) / 180) * 0.5);

  const horizontalRadius = 4.65;
  const verticalRadius = 3.55;
  const distV = verticalRadius / (halfTan * 0.86);
  const distH = horizontalRadius / (halfTan * safeAspect * 0.88);
  return Math.max(distV, distH, 11.2);
}

export function applyOrbitDragDelta(
  state: PreviewOrbitState,
  dx: number,
  dy: number,
  dtSec: number,
): void {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
  const dYaw = -dx * ORBIT_YAW_SENSITIVITY;
  const dPitch = dy * ORBIT_PITCH_SENSITIVITY;

  state.yaw = normalizePreviewYaw(state.yaw + dYaw);
  state.pitch = clampPreviewPitch(state.pitch + dPitch);
  state.idlePauseRemaining = IDLE_RESUME_DELAY;

  const safeDt = Math.max(0.008, Math.min(0.1, Number.isFinite(dtSec) ? dtSec : 0.016));
  const targetVelYaw = Math.max(-6, Math.min(6, dYaw / safeDt));
  const targetVelPitch = Math.max(-4, Math.min(4, dPitch / safeDt));
  state.velYaw = state.velYaw * 0.45 + targetVelYaw * 0.55;
  state.velPitch = state.velPitch * 0.45 + targetVelPitch * 0.55;
}

/**
 * Advances inertial spin and optional gentle turntable drift.
 * Returns true if orientation changed (indicating a redraw is needed).
 */
export function stepPreviewOrbit(
  state: PreviewOrbitState,
  dtSec: number,
  options: { reducedMotion: boolean },
): boolean {
  const dt = Math.max(0, Math.min(0.05, Number.isFinite(dtSec) ? dtSec : 0));
  if (dt <= 0 || state.isDragging) return false;

  let changed = false;

  if (Math.abs(state.velYaw) > 0.003 || Math.abs(state.velPitch) > 0.003) {
    state.yaw = normalizePreviewYaw(state.yaw + state.velYaw * dt);
    state.pitch = clampPreviewPitch(state.pitch + state.velPitch * dt);
    const yawDecay = Math.exp(-5.4 * dt);
    const pitchDecay = Math.exp(-7.2 * dt);
    state.velYaw *= yawDecay;
    state.velPitch *= pitchDecay;
    if (Math.abs(state.velYaw) <= 0.003) state.velYaw = 0;
    if (Math.abs(state.velPitch) <= 0.003) state.velPitch = 0;
    changed = true;
  } else if (!options.reducedMotion) {
    if (state.idlePauseRemaining > 0) {
      state.idlePauseRemaining = Math.max(0, state.idlePauseRemaining - dt);
    } else {
      state.yaw = normalizePreviewYaw(state.yaw + IDLE_DRIFT_SPEED * dt);
      changed = true;
    }
  }

  return changed;
}

export interface CarouselCardMetric {
  offsetLeft: number;
  offsetWidth: number;
}

/**
 * Computes the clamped scrollLeft that centers a card inside a snap-center horizontal
 * carousel track. Always matches CSS `scroll-snap-align: center` so programmatic
 * Prev/Next/dot navigation never fights scroll-snap on phones, tablets, or landscape viewports.
 */
export function computeCarouselScrollTarget(
  card: CarouselCardMetric,
  clientWidth: number,
  scrollWidth: number,
): number {
  if (
    !Number.isFinite(card.offsetLeft) ||
    !Number.isFinite(card.offsetWidth) ||
    !Number.isFinite(clientWidth) ||
    !Number.isFinite(scrollWidth)
  ) {
    return 0;
  }
  const maxScroll = Math.max(0, scrollWidth - clientWidth);
  if (maxScroll <= 1) return 0;
  const centeredLeft = card.offsetLeft - (clientWidth - card.offsetWidth) * 0.5;
  return Math.max(0, Math.min(maxScroll, centeredLeft));
}

/**
 * Resolves the active carousel slide index from the current scrollLeft by finding
 * the card whose centered scroll target is closest to scrollLeft.
 */
export function resolveCarouselActiveIndex(
  cards: readonly CarouselCardMetric[],
  scrollLeft: number,
  clientWidth: number,
  scrollWidth: number,
): number {
  if (cards.length === 0) return 0;
  const maxScroll = Math.max(0, scrollWidth - clientWidth);
  if (maxScroll <= 4 || !Number.isFinite(scrollLeft)) return 0;
  if (scrollLeft <= 4) return 0;
  if (scrollLeft >= maxScroll - 4) return cards.length - 1;

  let closestIdx = 0;
  let closestDist = Infinity;
  for (let i = 0; i < cards.length; i++) {
    const target = computeCarouselScrollTarget(cards[i], clientWidth, scrollWidth);
    const dist = Math.abs(target - scrollLeft);
    if (dist < closestDist) {
      closestDist = dist;
      closestIdx = i;
    }
  }
  return closestIdx;
}
