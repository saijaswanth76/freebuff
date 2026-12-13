# FreeBuff Android app

The Android app is a Capacitor shell around the existing React frontend. It uses the
same production API and MongoDB database as the website. No page or API was copied
into a separate project.

## 1. Architecture report

| Part | Current implementation |
|------|------------------------|
| Web frontend | React 18, Vite 6, Tailwind CSS 4, React Router 6 |
| Android shell | Capacitor 9.2, `com.freebuff.app`, Android min SDK 26, compile/target SDK 37 |
| Backend | Node.js, Express, Socket.IO, JWT |
| Database | MongoDB + Mongoose |
| Auth | JWT in an httpOnly cookie on the web; JWT in app-private Preferences on Android |
| API origin | Android calls `https://food-donation-34al.onrender.com` directly over HTTPS |
| Real-time | Socket.IO with the JWT in the handshake |
| Push | Firebase Cloud Messaging through `@capacitor/push-notifications`; backend sends HTTP v1 messages |
| Maps | Google Maps JavaScript API inside the WebView, with a schematic fallback |

### Roles and dashboards

FreeBuff has four backend roles: `ADMIN`, `DONOR`, `NGO` and `VOLUNTEER`. A restaurant is a
`DONOR` account with `donorCategory: "Restaurant"`. The backend still checks the role on
every request. The app never accepts a role from local storage or a query string.

| User | Landing route |
|------|---------------|
| Admin | `/admin` |
| Donor | `/donor` |
| Restaurant donor | `/donor` (restaurant donation form and branding) |
| NGO | `/ngo` |
| Volunteer | `/volunteer` |

The login response contains the server-side role. `HOME_BY_ROLE` sends the user to the
matching dashboard, and `ProtectedRoute` blocks every other dashboard.

## 2. Native features

- Bottom navigation for all roles, with safe-area padding.
- Offline banner and automatic Socket.IO reconnect.
- Android back button: closes dialogs, goes back, or minimises the app at the root.
- Status bar, splash screen, adaptive icon and keyboard resize mode.
- Camera button on the donation form (`@capacitor/camera`).
- Current-location buttons use the native Geolocation permission flow.
- Volunteer online mode uses a background location watcher with an Android foreground-service notification.
- Google Maps turn-by-turn navigation through the Google Maps app, with a browser fallback.
- FCM token registration after login; token removal on logout.
- Notification tap opens the correct role screen.
- In-app privacy policy at `/privacy`.

## 3. Versions and prerequisites

- Node.js 24 or later (Capacitor 9 requirement).
- Java 21 (Android Studio's bundled JBR works).
- Android Studio 2026.1.4 or later, with Android SDK Platform 37 and Build-Tools 37.
- `ANDROID_HOME` must point to the Android SDK.

The project already contains the Android platform. If you clone without it:

```bash
cd client
npm install
npx cap add android
```

## 4. Build and run

```bash
cd client
npm install
npm run build:android     # vite build --mode android && cap sync android
npm run android:open      # opens Android Studio
```

Command-line debug build on Windows:

```bash
set JAVA_HOME=C:\Program Files\Android\Android Studio\jbr
set ANDROID_HOME=%LOCALAPPDATA%\Android\Sdk
cd client\android
gradlew.bat assembleDebug
```

APK output: `client/android/app/build/outputs/apk/debug/app-debug.apk`.

Install it on a USB device with developer mode:

```bash
adb install -r client/android/app/build/outputs/apk/debug/app-debug.apk
```

## 5. Firebase Cloud Messaging

1. Create a Firebase project and add an Android app with package `com.freebuff.app`.
2. Download `google-services.json`.
3. Put it at `client/android/app/google-services.json`. This file is git-ignored.
4. Add these SHA-1 and SHA-256 fingerprints in Firebase for Google Sign-In or Play Integrity if you add those features later. They are not needed for basic FCM.
5. On Render, set `FIREBASE_SERVICE_ACCOUNT` to the service-account JSON on one line, or its base64.
6. Run `npm run build:android` again.

Without `google-services.json`, the app still builds and runs. Push registration logs a
warning, and in-app/Socket.IO notifications continue to work.

## 6. Google Maps

Set `VITE_GOOGLE_MAPS_API_KEY` in `client/.env.android` before the release build.
Enable **Maps JavaScript API** and **Directions API**. Restrict the key to:

- `https://freebuff-roan.vercel.app`
- `https://localhost` (Capacitor Android WebView)

Without a key, the app shows a schematic map from the same coordinates. Navigation
still opens Google Maps.

## 7. Backend configuration

Render variables:

```text
MONGODB_URI=...
JWT_SECRET=...
CLIENT_ORIGINS=https://freebuff-roan.vercel.app,https://localhost,capacitor://localhost
FIREBASE_SERVICE_ACCOUNT=...
```

`server/app.js` and `server/realtime.js` now trust `https://localhost` and
`capacitor://localhost` in addition to `CLIENT_ORIGINS`, so the Android origins work
without weakening role checks. The app uses HTTPS only and sets
`android:usesCleartextTraffic="false"`.

## 8. Signing and the Play Store bundle

Do not commit a keystore or passwords. The release key exists only on the build
computer. Back it up now; losing it blocks every future update.

| Item | Location |
|------|----------|
| Release keystore | `client/android/freebuff-release.jks` (git-ignored) |
| Key alias | `freebuff` |
| Passwords | `client/android/keystore.properties` (git-ignored) |
| Signed APK | `client/android/app/build/outputs/apk/release/app-release.apk` |
| Signed bundle | `client/android/app/build/outputs/bundle/release/app-release.aab` |

**Backup:** copy `freebuff-release.jks` and `keystore.properties` to a password
manager or an encrypted drive outside this repository. Keep two copies in different
places. Do not send them in chat or email.

To make a new key on another computer:

```bash
keytool -genkeypair -v -keystore client/android/freebuff-release.jks -alias freebuff \
  -keyalg RSA -keysize 4096 -validity 10000
```

`client/android/keystore.properties` must contain:

```properties
storeFile=../freebuff-release.jks
storePassword=YOUR_STORE_PASSWORD
keyAlias=freebuff
keyPassword=YOUR_KEY_PASSWORD
```

Build the signed APK and the signed App Bundle:

```bash
cd client/android
gradle assembleRelease bundleRelease
```

On Windows use the helper, which sets Java and the SDK and refreshes the web assets:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File client\android-build.ps1
powershell.exe -NoProfile -ExecutionPolicy Bypass -File client\android-build.ps1 -BundleRelease
```

The Gradle file uses the release key only when `keystore.properties` exists. Without it,
the project still builds debug APKs and an unsigned release bundle.

## 9. Public download without the Play Store

The website page `/download` gives the signed APK to anyone. The file ships with the
site in `client/public/freebuff-1.0.0.apk`, and the button links to `/freebuff-1.0.0.apk`.
So the download works as soon as the site is deployed; GitHub Releases are optional.

To publish a new version:

1. Increase `versionCode` and `versionName` in `client/android/app/build.gradle`.
2. Build the APK with `assembleRelease`.
3. Copy it to `client/public/freebuff-<versionName>.apk`.
4. Change `APK_URL` and `APK_SHA256` in `client/src/pages/DownloadApp.jsx` to the new
   file name and the SHA-256 value from `release/SHA256SUMS.txt`.
5. Rebuild the site and deploy it.

The `headers` block in `client/vercel.json` sets the app content type for every file
named `freebuff-<version>.apk` (source `/freebuff-(.*)\.apk`), so a new version does
not need a change to that file.

Optional: also attach the APK to a GitHub release. Open **Releases**, **Draft a new
release**, tag it (for example `v1.0.0`), attach the file and put its SHA-256 value in
the notes. Then you can use a GitHub URL for `APK_URL` instead.

## 10. Google Play checklist

1. Set the final version code and version name in `client/android/app/build.gradle`.
2. Upload `app-release.aab` to Play Console.
3. Use the 512 × 512 icon and 1024 × 500 feature graphic in `store/`.
4. Add 2–8 phone screenshots. Use 9:16 or 16:9 images with no device frame requirement.
5. Publish the privacy policy at `https://freebuff-roan.vercel.app/privacy`.
6. Complete Data safety with `store/data-safety.md`.
7. Complete the permission declarations with `store/permissions.md`.
8. Complete content rating with `store/content-rating.md`.
9. Declare background location in Play Console, because volunteers use it while online.
10. Target API 36 or later for new apps. This project targets API 37, which meets the
    requirement in force since 31 August 2026.
11. Test the internal testing track first. Do not publish automatically.

## 11. Test report

See `store/test-report.md`. The web build, backend tests and Android Gradle build are
run from this repository. Real Firebase, Maps, camera and background-location tests need
a physical Android device and your credentials.

## 12. Known limits

- A real Firebase project and `google-services.json` are required for push.
- A restricted Google Maps key is required for live Google Maps tiles.
- Android can delay WebView network calls after five minutes in the background. The
  location watcher keeps running, but if a very long delivery continues with the screen
  off, check that GPS points arrive. Keep the delivery under test.
- A Google Play Console account, the store listing and the review are steps only you
  can do. The signed bundle is ready to upload.
