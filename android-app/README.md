# NOVA Android APK (`android-app`)

This is the Android Studio / Gradle project for NOVA.
Frontend HTML, CSS, JavaScript, KaTeX math styles/fonts, and icons are compiled and bundled inside `app/src/main/assets/www/` and served via AndroidX `WebViewAssetLoader` at `https://appassets.androidplatform.net/index.html`.

---

## Architecture Overview

1. **Bundled WebView Frontend (`WebViewAssetLoader`)**
   - `MainActivity.kt` loads `https://appassets.androidplatform.net/index.html` from local APK assets via `AssetsWwwPathHandler.kt` and connects to the NOVA online API backend.
2. **Firebase Auth & Native Android Google Sign-In**
   - `MainActivity.kt` integrates **Android Credential Manager** (`GetGoogleIdOption`) via `window.NovaAndroidBridge.startGoogleSignIn()`, returning a verified Google ID Token to JS, which completes Firebase Auth with `signInWithCredential(auth, GoogleAuthProvider.credential(idToken))`.
3. **Native Helpers**
   - Direct PDF download/export via `MediaStore` / `FileProvider`, native file chooser, dynamic dark/light status bar theming, and auto-keyboard composer focus.

---

## Prerequisites for Building the Debug APK

- **JDK 17** (`java -version` → 17.x)
- **Android SDK** (`compileSdk 35`, Android Build-Tools 35, Platform-Tools)
- **Android Studio** (Ladybug / Meerkat or newer) **OR** standalone **Gradle 8.10.2+**

---

## Step 1: Bundle the Latest Web Frontend into the APK

From the repository root:

```bash
npm install
npm run build:android
```

This runs `vite build` into `dist/` and copies all compiled assets into:
`android-app/app/src/main/assets/www/`

---

## Step 2: One-Time Firebase & Google Sign-In Setup

1. **Authorize the Local Asset Origin in Firebase Auth**:
   - Open [Firebase Console](https://console.firebase.google.com) → **Authentication → Settings → Authorized domains** → add:
     ```
     appassets.androidplatform.net
     ```
2. **Register Android App Package & Debug SHA-1**:
   - Package name: `com.nova.pro.assistant`
   - Get your local debug SHA-1:
     ```bash
     keytool -list -v -keystore ~/.android/debug.keystore -alias androiddebugkey -storepass android -keypass android
     ```
3. **(Optional) Override Backend URL / Web Client ID**:
   - Create `android-app/local.properties` (never commit secrets):
     ```properties
     sdk.dir=/path/to/your/Android/Sdk
     NOVA_API_BASE_URL=https://ais-pre-nlooqgpt6pw5fyaprkznki-140620730453.asia-east1.run.app
     GOOGLE_WEB_CLIENT_ID=404445835558-69qas05cft9aiksob6bobnfai6ae724n.apps.googleusercontent.com
     ```

---

## Step 3: Build the Debug APK

### Option A — Android Studio (Recommended)
1. Open **Android Studio** (JDK 17 configured under *Settings → Build Tools → Gradle*).
2. Click **Open** and select the `android-app/` directory.
3. Build the Debug APK via **Build → Build Bundle(s) / APK(s) → Build APK(s)**.

### Option B — Command Line (Gradle Wrapper Included)
```bash
cd android-app
./gradlew assembleDebug
```

**Generated Debug APK path:**
`android-app/app/build/outputs/apk/debug/app-debug.apk`
