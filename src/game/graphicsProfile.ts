import { getNativePlatform } from '../native/mobileBridge';

export type GraphicsTier = 'high' | 'medium' | 'low';

export interface GraphicsDeviceHints {
  platform?: 'ios' | 'android' | 'web';
  userAgent?: string;
  maxTouchPoints?: number;
  deviceMemoryGb?: number;
  hardwareConcurrency?: number;
  prefersReducedMotion?: boolean;
}

export interface GraphicsProfile {
  tier: GraphicsTier;
  dpr: [number, number];
  antialias: boolean;
  shadowMapSize: number;
  shadowRadius: number;
  roundedBoxSmoothness: number;
  useClearcoat: boolean;
  useDeskBumpMap: boolean;
  anisotropy: number;
  stardustScale: number;
  maxDustPuffs: number;
  fireworkCount: number;
  fireworkSparksPerRocket: number;
  confettiCount: number;
  reducedMotion: boolean;
}

const HIGH_PROFILE: GraphicsProfile = {
  tier: 'high',
  dpr: [1, 2],
  antialias: true,
  shadowMapSize: 1024,
  shadowRadius: 4,
  roundedBoxSmoothness: 4,
  useClearcoat: true,
  useDeskBumpMap: true,
  anisotropy: 4,
  stardustScale: 1.0,
  maxDustPuffs: 160,
  fireworkCount: 5,
  fireworkSparksPerRocket: 32,
  confettiCount: 84,
  reducedMotion: false,
};

const MEDIUM_PROFILE: GraphicsProfile = {
  tier: 'medium',
  dpr: [1, 1.5],
  antialias: true,
  shadowMapSize: 512,
  shadowRadius: 3,
  roundedBoxSmoothness: 2,
  useClearcoat: false,
  useDeskBumpMap: true,
  anisotropy: 2,
  stardustScale: 0.7,
  maxDustPuffs: 96,
  fireworkCount: 4,
  fireworkSparksPerRocket: 22,
  confettiCount: 52,
  reducedMotion: false,
};

const LOW_PROFILE: GraphicsProfile = {
  tier: 'low',
  dpr: [1, 1.25],
  antialias: false,
  shadowMapSize: 512,
  shadowRadius: 2,
  roundedBoxSmoothness: 2,
  useClearcoat: false,
  useDeskBumpMap: false,
  anisotropy: 1,
  stardustScale: 0.45,
  maxDustPuffs: 64,
  fireworkCount: 3,
  fireworkSparksPerRocket: 16,
  confettiCount: 28,
  reducedMotion: false,
};

/**
 * Resolves a device-appropriate WebGL graphics budget for desktop, iOS (WKWebView),
 * and Android (WebView/Chrome) devices without affecting core gameplay geometry.
 */
export function resolveGraphicsProfile(hints: GraphicsDeviceHints = {}): GraphicsProfile {
  const platform = hints.platform ?? 'web';
  const ua = hints.userAgent ?? '';
  const maxTouchPoints = hints.maxTouchPoints ?? 0;
  const deviceMemoryGb =
    typeof hints.deviceMemoryGb === 'number' && Number.isFinite(hints.deviceMemoryGb)
      ? hints.deviceMemoryGb
      : undefined;
  const hardwareConcurrency =
    typeof hints.hardwareConcurrency === 'number' && Number.isFinite(hints.hardwareConcurrency)
      ? hints.hardwareConcurrency
      : undefined;
  const prefersReducedMotion = Boolean(hints.prefersReducedMotion);

  if (prefersReducedMotion) {
    return {
      ...LOW_PROFILE,
      confettiCount: 0,
      reducedMotion: true,
    };
  }

  const isIOS = platform === 'ios' || /iPhone|iPad|iPod/i.test(ua);
  const isIPadOSDesktopUA = /Macintosh/i.test(ua) && maxTouchPoints > 1;
  const isAndroid = platform === 'android' || /Android/i.test(ua);
  const isMobileTouch = /Mobile/i.test(ua);

  const isLowEndAndroid =
    isAndroid &&
    ((deviceMemoryGb !== undefined && deviceMemoryGb <= 3) ||
      (hardwareConcurrency !== undefined && hardwareConcurrency <= 4));

  if (isLowEndAndroid) {
    return { ...LOW_PROFILE };
  }

  if (isIOS || isIPadOSDesktopUA || isAndroid || isMobileTouch) {
    return { ...MEDIUM_PROFILE };
  }

  return { ...HIGH_PROFILE };
}

let cachedRuntimeProfile: GraphicsProfile | null = null;

export function getRuntimeGraphicsProfile(): GraphicsProfile {
  if (cachedRuntimeProfile) return cachedRuntimeProfile;

  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return { ...HIGH_PROFILE };
  }

  const nav = navigator as Navigator & { deviceMemory?: number };
  const prefersReducedMotion =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false;

  cachedRuntimeProfile = resolveGraphicsProfile({
    platform: getNativePlatform(),
    userAgent: nav.userAgent || '',
    maxTouchPoints: nav.maxTouchPoints || 0,
    deviceMemoryGb: nav.deviceMemory,
    hardwareConcurrency: nav.hardwareConcurrency,
    prefersReducedMotion,
  });

  return cachedRuntimeProfile;
}
