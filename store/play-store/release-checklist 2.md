# Tiered Tactics — Google Play Store Release Checklist

## 1. Generate a Play App Signing Upload Keystore (One-Time)

Store the keystore **outside** the repository (never commit `.jks` or `keystore.properties`):

```bash
mkdir -p ~/.android-keystores
keytool -genkeypair -v \
  -keystore ~/.android-keystores/tiered-tactics-upload.jks \
  -keyalg RSA -keysize 2048 -validity 10000 \
  -alias tieredtactics
chmod 600 ~/.android-keystores/tiered-tactics-upload.jks
```

Create `android/keystore.properties` (gitignored, mode `0600`) from `android/keystore.properties.example`.

## 2. Build & Verify Android Release Bundle (.aab) & APK

```bash
# Sync web bundle into Android assets and run full compliance audit
npm run build:android
npm run check:android

# Build signed (or unsigned if no keystore.properties yet) Google Play .aab & .apk:
npm run android:release
```

Outputs:
- Play Store App Bundle: `android/app/build/outputs/bundle/release/app-release.aab`
- Sideloadable APK: `android/app/build/outputs/apk/release/app-release.apk` (or `app-release-unsigned.apk` when no upload keystore is configured yet)

## 3. Upload to Google Play Console

1. Create app **Tiered Tactics** (`com.tieredtactics.app`) in Google Play Console.
2. Upload `app-release.aab` to the **Internal testing** track first.
3. Upload `assets/play-icon-512.png` (512×512) and `assets/play-feature-graphic-1024x500.png` (1024×500) plus phone and 7"/10" tablet screenshots.
4. Paste listing text & Data Safety answers from `store/play-store/play-store-metadata.md`, host `store/play-store/privacy-policy.html`, complete IARC Content Rating, and roll out to Closed Testing / Production.
