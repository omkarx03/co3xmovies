# CO3XMOVIES — Native Android Application

Native Android application for **CO3XMOVIES**, built with **Kotlin**, **Jetpack Compose (Material 3)**, **Media3 ExoPlayer (HLS + Progressive MP4/MKV)**, **Coil**, and **OkHttp**. Connects directly to the deployed CO3XMOVIES backend (`https://co3xmovies.vercel.app`) without altering the existing website or server APIs.

---

## App Configuration

- **App Name**: `CO3XMOVIES`
- **Application ID**: `com.co3xmovies.app`
- **Minimum SDK**: Android 7.0 (`minSdk = 24`)
- **Target / Compile SDK**: Android 15 (`targetSdk = 35`, `compileSdk = 35`)
- **Version**: `1.0.0` (`versionCode = 1`)
- **Backend API Base URL**: Configured in `app/build.gradle.kts` via `BuildConfig.API_BASE_URL` (`https://co3xmovies.vercel.app`).

---

## Architecture & Features

- **Home (`HomeScreen`)**: Hero spotlight carousel, Featured, Trending, New Releases, Popular, Recommended, and Worldwide Cinema shelves (`All Worldwide`, `Hollywood`, `Bollywood`, `South Indian`, `Korean`, `Anime`, `Spanish`, `Punjabi`, `Netflix`, `Prime Video`, `Dual Audio`).
- **Movies & Web Series (`CatalogScreen`)**: Responsive adaptive grid with 24 movie categories, 8 series categories, and pagination (`Load More Titles`).
- **Fullscreen Search (`SearchScreen`)**: Instant debounced search via `/api/search`, filter tabs (`All`, `Movies`, `Series`, `Anime`), result count, and Popular & Trending quick browse.
- **Details (`DetailsScreen`)**: Clean details view with backdrop hero, poster, storyline, **Watch Movie**, **Watch List**, and **Download** action buttons, plus Web Series episode list with resume timestamps.
- **Native Video Player (`PlayerOverlay` via Media3 ExoPlayer)**:
  - Hardware-accelerated HLS (`.m3u8` via `/api/proxy`) & direct progressive MP4/MKV playback
  - Center Play/Pause + Rewind/Forward 10s (plus double-tap left/right gestures)
  - Vertical **Brightness** bar (left) and **Volume** bar (right)
  - Playback speed (`0.5x` – `2x`), Quality selector (`Auto`, `1080p`, `720p`, `480p`), Aspect (`Fit`/`Fill`), Audio & Subtitle track switching, Screen Lock, Next Episode, lazy episode resolution (`?ep=`), automatic backup mirror failover, and persistent resume positions
- **Mobile Optimizations**: 32 MB OkHttp HTTP cache + connection pooling, 120 MB Coil disk cache + 25% memory cache, `/api/poster` + `/api/proxy` image fallback, R8 minification + resource shrinking, and tuned ExoPlayer mobile buffering (`15s`–`50s` buffer window).

---

## Prerequisites

1. **JDK 17** (note: `JAVA_HOME` must point to the JDK root, **not** `\bin`):
   ```powershell
   $env:JAVA_HOME = "C:\Program Files\Eclipse Adoptium\jdk-17.0.17.10-hotspot"
   ```
2. **Android SDK** configured in `local.properties`:
   ```properties
   sdk.dir=C\:\\Users\\<YOUR_USER>\\AppData\\Local\\Android\\Sdk
   ```
   Required SDK components: `platforms;android-35`, `build-tools;35.0.0`, `platform-tools`.

---

## Keystore & Signing Setup

Release signing configuration reads `keystore.properties` (excluded from Git via `.gitignore`—copy `keystore.properties.example` to `keystore.properties` if setting up on a fresh machine):

```properties
storeFile=keystore/co3xmovies-release.jks
storePassword=<YOUR_STORE_PASSWORD>
keyAlias=co3xmovies
keyPassword=<YOUR_KEY_PASSWORD>
```

To generate a new release keystore:

```powershell
keytool -genkeypair -v `
  -keystore keystore\co3xmovies-release.jks `
  -storetype PKCS12 `
  -alias co3xmovies `
  -keyalg RSA -keysize 2048 -validity 10000
```

> Keep `keystore/co3xmovies-release.jks` and `keystore.properties` backed up securely outside source control if publishing updates to Google Play.

---

## Build Signed Release APK & App Bundle (AAB)

Run from `CO3XMOVIES\android-app`:

```powershell
$env:JAVA_HOME = "C:\Program Files\Eclipse Adoptium\jdk-17.0.17.10-hotspot"

# Signed Release APK (direct sideload/distribution)
.\gradlew.bat assembleRelease --no-daemon

# Signed Android App Bundle (Google Play Store distribution)
.\gradlew.bat bundleRelease --no-daemon

# Or build both in one command:
.\gradlew.bat assembleRelease bundleRelease --no-daemon
```

### Build Outputs

- **Release APK**: `app/build/outputs/apk/release/app-release.apk` (and `release/CO3XMOVIES-v1.0.0-release.apk`)
- **Release AAB**: `app/build/outputs/bundle/release/app-release.aab` (and `release/CO3XMOVIES-v1.0.0-release.aab`)

---

## Verify & Install APK

Verify APK signature schemes & metadata:

```powershell
& "$env:LOCALAPPDATA\Android\Sdk\build-tools\35.0.0\apksigner.bat" verify --verbose --print-certs .\release\CO3XMOVIES-v1.0.0-release.apk
```

Install directly on a connected Android device via USB Debugging (`adb`):

```powershell
& "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe" install -r .\release\CO3XMOVIES-v1.0.0-release.apk
```

Or transfer `CO3XMOVIES-v1.0.0-release.apk` directly to any Android 7.0+ phone and tap to install (allowing installation from unknown sources when prompted).
