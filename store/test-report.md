# FreeBuff Android test report

Date: 12 December 2026
Package: com.freebuff.app (version 1.0.0, versionCode 1)
Android: min SDK 26, target/compile SDK 37

## 1. Web production build

Command:

```bash
cd client && npm run build
```

Result: PASS. Vite built the app. Only the large-chunk warning remained.
`npm run build:android` (web build + `cap sync android`) also passed.

## 2. Backend tests

Command:

```bash
cd server && npm test
```

Result: PASS — 78/78 tests, 14 suites.

One dispatch test failed on the first run ("expires an offer and offers the job
to the next candidate": expected `offered`, got `expired`). It passed when the
dispatch file was run alone, and the full suite passed on the second full run.
It is a timing-sensitive test; no server code was changed for it.

## 3. Mobile web flow (same code as the Android WebView)

Dev server + in-memory seeded API. Accounts use password `Demo@123`.

- Volunteer login at 390×844: bottom tabs `Deliver / History / Tasks / Profile`
  rendered; no horizontal overflow.
- Play Store screenshots captured at 1080×1920 (9:16) in `store/screenshots/`:
  `01-login.png`, `02-volunteer.png`, `03-donor.png`, `04-restaurant.png`,
  `05-ngo.png`, `06-admin.png`.
- During screenshot review a real bug was found and fixed: the mobile rule
  `.dashboard-shell .shell { padding-bottom: ... }` also matched the header's
  inner shell, which pushed the header content out of its fixed height and cut
  off the logo, menu button, bell and logout icons. The rule is now scoped to
  the content shell (`.dashboard-shell > .shell`). Screenshots were re-taken
  after the fix.

## 4. Android Gradle build

Setup done on this machine:

- Android SDK Platform 37.0 installed (`android.jar` present).
- `npm run build:android` syncs the web build into `client/android`.
- Java: Android Studio bundled JBR 21 at
  `C:\Program Files\Android\Android Studio\jbr`.

Gradle 9.8.2 was downloaded from services.gradle.org (the download was slow,
about 40 KB/s, but it finished; SHA-256 verified against the published
`21bd5da2…e389607`). It is unpacked at `%TEMP%\gradle-dists\gradle-9.8.2`.
The locally cached Gradle 9.5.0 cannot run AGP 9.4.1 (it needs Gradle 9.6+).

Command that was run:

```bash
cd client && npm run build:android

cd client/android
export JAVA_HOME="/c/Program Files/Android/Android Studio/jbr"
export ANDROID_HOME="$LOCALAPPDATA/Android/Sdk"
export PATH="$TEMP/gradle-dists/gradle-9.8.2/bin:$JAVA_HOME/bin:$PATH"
gradle assembleDebug
```

Result: PASS — `BUILD SUCCESSFUL in 13m 25s`, 403 tasks.

APK: `client/android/app/build/outputs/apk/debug/app-debug.apk` (22 MB).
`aapt2 dump badging` reports `com.freebuff.app`, versionCode 1, versionName
1.0.0, minSdk 26, targetSdk 37.

Only warnings appeared: an incomplete NDK folder (`ndk\28.2.13676358` has no
`source.properties`), so four `.so` files were packaged without stripping.
This does not block the build.

Release bundle: add `-BundleRelease` to `client\android-build.ps1` (needs
`keystore.properties` for a signed AAB). Status: not built yet.

The APK was not installed or run on a device or emulator in this session.

## 5. Not verified (needs your credentials or a real device)

- FCM push delivery (needs a Firebase project + `google-services.json`).
- Background location on a physical Android device.
- Google Maps live tiles (needs a restricted Maps API key).
- Camera capture on a device.
- Signed release AAB (needs your release keystore; none was created or used).

## 6. Summary

| Check | Result |
|---|---|
| Web production build | PASS |
| Backend test suite (78 tests) | PASS |
| Mobile layout at phone size | PASS (header bug found and fixed) |
| Play Store screenshots (1080×1920) | DONE, visually reviewed |
| Android Gradle debug build | BLOCKED on Gradle download speed |
| Real device / FCM / Maps / camera | NOT VERIFIED |
