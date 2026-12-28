# Tiered Tactics — 3D Science Trivia Board Game

Cross-platform **Apple App Store (iOS & iPadOS)**, **Google Play Store (Android)**, and **Web** edition of **Tiered Tactics** (`com.tieredtactics.app`), built with **Capacitor 9**, **React 19**, **Three.js / React Three Fiber**, **Tailwind CSS v4**, and optional **Firebase Cloud Rooms**.

## Key Capabilities

- **100% Offline-First Play**: Instant **Solo vs Bot** and **2-Player Pass & Play** with 5 built-in GCSE Science decks (Biology, Physics P2, Chemistry C1, Chemistry C2, Chemistry C1 & C2) and self-hosted `.woff2` fonts (zero external CDN requests).
- **Optional Online Rooms**: WKWebView-safe Firebase Auth (`initializeAuth` without popup/redirect resolver) supporting Quick Guest or Email/Password rooms, native Share Sheet room invites, and in-app **Delete Account**.
- **Native iOS & Android Wrappers**:
  - iOS SwiftUI `@main` lifecycle, `AVAudioSession.setCategory(.ambient)`, Universal iPhone + iPad 4-orientation support, opaque full-bleed 1024×1024 App Icon, `PrivacyInfo.xcprivacy` bundled in Xcode Resources, and one-command TestFlight automation (`npm run testflight`).
  - Android Edge-to-Edge `MainActivity`, display cutout support, Adaptive Icons across `mdpi`–`xxxhdpi`, R8 minification & resource shrinking, HTTPS-only manifest, and automated `.aab` / `.apk` builder (`npm run android:release`).

## Commands

```bash
# Build web bundle and sync into iOS & Android native projects
npm run build:mobile

# Run TypeScript check, unit tests, Apple App Store & Google Play Store compliance audits
npm test

# Run headless Playwright responsive UI verification across iPhone, iPad & Android viewports
npm run test:ui

# Apple App Store / TestFlight
npm run testflight:check
npm run testflight:archive
npm run testflight

# Google Play Store (.aab & .apk)
npm run android:release
```

See [store/app-store/release-checklist.md](./store/app-store/release-checklist.md) and [store/play-store/release-checklist.md](./store/play-store/release-checklist.md) for store submission details.
