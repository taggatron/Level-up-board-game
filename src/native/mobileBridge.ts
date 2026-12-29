import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { Share } from '@capacitor/share';
import { SplashScreen } from '@capacitor/splash-screen';
import { StatusBar, Style } from '@capacitor/status-bar';

export const APP_VERSION = '1.0.0';
export const APP_BUILD = '2';

export interface ShareResult {
  ok: boolean;
  canceled?: boolean;
  method?: 'native_share' | 'web_share' | 'clipboard';
  error?: string;
}

export interface NativeMobileRuntime {
  isNativePlatform: () => boolean;
  getPlatform: () => string;
  splashHide: (options: { fadeOutDuration: number }) => Promise<void>;
  statusBarSetStyle: (options: { style: Style }) => Promise<void>;
  statusBarHide: () => Promise<void>;
  addAppStateListener: (
    listener: (state: { isActive: boolean }) => void,
  ) => Promise<{ remove: () => Promise<void> }>;
  addBackButtonListener: (
    listener: (event: { canGoBack: boolean }) => void,
  ) => Promise<{ remove: () => Promise<void> }>;
  minimizeApp?: () => Promise<void>;
  exitApp?: () => Promise<void>;
  share: (options: { title: string; text: string; dialogTitle?: string }) => Promise<unknown>;
  impact: (style: ImpactStyle) => Promise<void>;
  notification: (type: NotificationType) => Promise<void>;
}

const defaultNativeRuntime: NativeMobileRuntime = {
  isNativePlatform: () => isCapacitorNativePlatform(),
  getPlatform: () => getNativePlatform(),
  splashHide: (options) => SplashScreen.hide(options),
  statusBarSetStyle: (options) => StatusBar.setStyle(options),
  statusBarHide: () => StatusBar.hide(),
  addAppStateListener: (listener) => CapApp.addListener('appStateChange', listener),
  addBackButtonListener: (listener) => CapApp.addListener('backButton', listener),
  minimizeApp: () => CapApp.minimizeApp(),
  exitApp: () => CapApp.exitApp(),
  share: (options) => Share.share(options),
  impact: (style) => Haptics.impact({ style }),
  notification: (type) => Haptics.notification({ type }),
};

export function isCapacitorNativePlatform(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function getNativePlatform(): 'ios' | 'android' | 'web' {
  try {
    const p = Capacitor.getPlatform();
    if (p === 'ios' || p === 'android') return p;
    return 'web';
  } catch {
    return 'web';
  }
}

export function isTouchFirstDevice(): boolean {
  if (isCapacitorNativePlatform()) return true;
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/iPhone|iPad|iPod|Mobile/i.test(ua)) return true;
  if (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1) return true;
  return 'ontouchstart' in window || navigator.maxTouchPoints > 0;
}

let splashHidden = false;

export async function hideNativeSplashScreen(
  runtime: Pick<NativeMobileRuntime, 'isNativePlatform' | 'splashHide'> = defaultNativeRuntime,
): Promise<void> {
  if (!runtime.isNativePlatform()) return;
  if (runtime === defaultNativeRuntime && splashHidden) return;
  if (runtime === defaultNativeRuntime) splashHidden = true;
  try {
    await runtime.splashHide({ fadeOutDuration: 280 });
  } catch {
    // Splash plugin unavailable in web runtime
  }
}

export function initNativeMobileExperience(
  options: {
    onAppActiveChange?: (isActive: boolean) => void;
    onHardwareBackButton?: () => boolean;
  },
  runtime: Pick<
    NativeMobileRuntime,
    | 'isNativePlatform'
    | 'statusBarSetStyle'
    | 'statusBarHide'
    | 'addAppStateListener'
    | 'addBackButtonListener'
    | 'minimizeApp'
    | 'exitApp'
  > = defaultNativeRuntime,
): () => void {
  if (!runtime.isNativePlatform()) {
    return () => {};
  }

  let disposed = false;
  let removeStateListener: (() => Promise<void>) | null = null;
  let removeBackListener: (() => Promise<void>) | null = null;

  void runtime.statusBarSetStyle({ style: Style.Dark }).catch(() => {});
  void runtime.statusBarHide().catch(() => {});

  void runtime
    .addAppStateListener(({ isActive }) => {
      if (disposed) return;
      if (isActive) {
        void runtime.statusBarHide().catch(() => {});
      }
      options.onAppActiveChange?.(isActive);
    })
    .then((handle) => {
      if (disposed) {
        void handle.remove().catch(() => {});
      } else {
        removeStateListener = () => handle.remove();
      }
    })
    .catch(() => {});

  void runtime
    .addBackButtonListener(() => {
      if (disposed) return;
      const handled = options.onHardwareBackButton?.() === true;
      if (!handled) {
        if (runtime.minimizeApp) {
          void runtime.minimizeApp().catch(() => {
            void runtime.exitApp?.().catch(() => {});
          });
        } else if (runtime.exitApp) {
          void runtime.exitApp().catch(() => {});
        }
      }
    })
    .then((handle) => {
      if (disposed) {
        void handle.remove().catch(() => {});
      } else {
        removeBackListener = () => handle.remove();
      }
    })
    .catch(() => {});

  return () => {
    disposed = true;
    if (removeStateListener) {
      void removeStateListener().catch(() => {});
      removeStateListener = null;
    }
    if (removeBackListener) {
      void removeBackListener().catch(() => {});
      removeBackListener = null;
    }
  };
}

export function triggerHapticImpact(
  style: 'light' | 'medium' | 'heavy' = 'light',
  runtime: Pick<NativeMobileRuntime, 'isNativePlatform' | 'impact'> = defaultNativeRuntime,
): void {
  if (!runtime.isNativePlatform()) return;
  const mapped =
    style === 'heavy'
      ? ImpactStyle.Heavy
      : style === 'medium'
        ? ImpactStyle.Medium
        : ImpactStyle.Light;
  void runtime.impact(mapped).catch(() => {});
}

export function triggerHapticNotification(
  type: 'success' | 'warning' | 'error' = 'success',
  runtime: Pick<NativeMobileRuntime, 'isNativePlatform' | 'notification'> = defaultNativeRuntime,
): void {
  if (!runtime.isNativePlatform()) return;
  const mapped =
    type === 'error'
      ? NotificationType.Error
      : type === 'warning'
        ? NotificationType.Warning
        : NotificationType.Success;
  void runtime.notification(mapped).catch(() => {});
}

export async function shareRoomCode(
  roomCode: string,
  playerName?: string,
  runtime: Pick<NativeMobileRuntime, 'isNativePlatform' | 'share'> = defaultNativeRuntime,
): Promise<ShareResult> {
  const cleanCode = roomCode.trim();
  if (!cleanCode) {
    return { ok: false, error: 'Missing room code.' };
  }

  const hostLabel = playerName?.trim() ? `${playerName.trim()} invited you to` : 'Join my';
  const shareText = `${hostLabel} a match in Tiered Tactics! Room Code: ${cleanCode}`;

  if (runtime.isNativePlatform()) {
    try {
      await runtime.share({
        title: 'Tiered Tactics Room Invite',
        text: shareText,
        dialogTitle: 'Share Room Code',
      });
      return { ok: true, method: 'native_share' };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err ?? '');
      if (/cancel/i.test(msg)) {
        return { ok: false, canceled: true, method: 'native_share' };
      }
      return { ok: false, error: msg || 'Unable to open share sheet.' };
    }
  }

  try {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      await navigator.share({
        title: 'Tiered Tactics Room Invite',
        text: shareText,
      });
      return { ok: true, method: 'web_share' };
    }
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return { ok: false, canceled: true, method: 'web_share' };
    }
  }

  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(cleanCode);
      return { ok: true, method: 'clipboard' };
    }
  } catch {
    // Fallback below
  }

  return { ok: false, error: 'Copy the room code manually to share.' };
}
