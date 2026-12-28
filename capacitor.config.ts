import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.tieredtactics.app',
  appName: 'Tiered Tactics',
  webDir: 'dist',
  ios: {
    contentInset: 'never',
    backgroundColor: '#1A252F',
    scrollEnabled: false,
    allowsLinkPreview: false,
    preferredContentMode: 'mobile',
    handleApplicationNotifications: false,
  },
  android: {
    backgroundColor: '#1A252F',
    allowMixedContent: false,
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    SplashScreen: {
      launchAutoHide: false,
      launchFadeOutDuration: 280,
      backgroundColor: '#1A252F',
      showSpinner: false,
    },
  },
};

export default config;
