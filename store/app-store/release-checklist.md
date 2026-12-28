# Tiered Tactics — Apple App Store & TestFlight Release Checklist

## 1. Prerequisites

1. **Bundle ID (`com.tieredtactics.app`)**: Registered in Apple Developer Portal (Universal iOS / iPadOS).
2. **App Store Connect App Record** (one-time manual step — Apple's REST API does not expose `POST /v1/apps`):
   - Open [App Store Connect](https://appstoreconnect.apple.com) → **My Apps** → **+** → **New App**.
   - Platforms: **iOS**
   - Name: `Tiered Tactics`
   - Primary Language: `English (U.K.)` or `English (U.S.)`
   - Bundle ID: `com.tieredtactics.app`
   - SKU: `TIEREDTACTICS-IOS-001`
3. **Local TestFlight Credentials** (gitignored, mode `0600`):
   ```bash
   cp .env.testflight.example .env.testflight
   chmod 600 .env.testflight
   # Fill in APPLE_TEAM_ID, ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_PATH
   ```

## 2. Build, Verify & Upload to TestFlight

```bash
# Pre-flight validation
npm run testflight:check

# Build web bundle, sync Capacitor iOS, run all tests & compliance audits,
# archive Release universal iOS build, and upload to App Store Connect / TestFlight:
npm run testflight

# Archive locally without uploading:
npm run testflight:archive
```

## 3. App Store Submission

1. Smoke test the TestFlight build on iPhone & iPad (Portrait & Landscape, Silent switch, Offline Solo vs Bot, Pass & Play, Online Rooms, Delete Account).
2. Host `store/app-store/privacy-policy.html` and `store/app-store/support.html` at public HTTPS URLs.
3. Paste fields from `store/app-store/app-store-metadata.md` into App Store Connect, match App Privacy to `PrivacyInfo.xcprivacy`, attach screenshots and the tested build, and submit for App Review.
