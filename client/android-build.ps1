# FreeBuff Android build helper (Windows PowerShell).
# Run: powershell.exe -NoProfile -ExecutionPolicy Bypass -File client\android-build.ps1 [-BundleRelease]
param(
    [switch]$BundleRelease,
    [string]$GradleZip = ""
)

$ErrorActionPreference = "Stop"

$SdkRoot = Join-Path $env:LOCALAPPDATA "Android\Sdk"
$JbrHome = "C:\Program Files\Android\Android Studio\jbr"
$Gradle  = Join-Path $env:USERPROFILE ".gradle\wrapper\dists\gradle-9.8.2-bin\*\gradle-9.8.2\bin\gradle.bat"

if (-not (Test-Path $JbrHome)) { throw "Android Studio JBR not found at $JbrHome" }
if (-not (Test-Path $SdkRoot)) { throw "Android SDK not found at $SdkRoot" }

$env:JAVA_HOME       = $JbrHome
$env:ANDROID_HOME    = $SdkRoot
$env:ANDROID_SDK_ROOT = $SdkRoot

$clientDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$androidDir = Join-Path $clientDir "android"

# 1) Refresh the web assets inside the Android project.
Push-Location $clientDir
try {
    npm run build:android
    if ($LASTEXITCODE -ne 0) { throw "npm run build:android failed" }
} finally { Pop-Location }

# 2) Find a Gradle 9.8+ binary. Prefer an already supplied zip, else the wrapper cache.
$gradleBat = Get-ChildItem $Gradle -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty FullName
if (-not $gradleBat) {
    foreach ($candidate in @(
        (Join-Path $env:TEMP "gradle-dists\gradle-9.8.2\bin\gradle.bat"),
        (Join-Path $env:TEMP "freebuff-gradle-9.8.2\gradle-9.8.2\bin\gradle.bat")
    )) {
        if (Test-Path $candidate) { $gradleBat = $candidate; break }
    }
}
if (-not $gradleBat -and $GradleZip -and (Test-Path $GradleZip)) {
    $dest = Join-Path $env:TEMP "freebuff-gradle-9.8.2"
    if (-not (Test-Path (Join-Path $dest "gradle-9.8.2\bin\gradle.bat"))) {
        Expand-Archive -Path $GradleZip -DestinationPath $dest -Force
    }
    $gradleBat = Join-Path $dest "gradle-9.8.2\bin\gradle.bat"
}
if (-not $gradleBat) {
    Write-Host "No Gradle 9.8 binary found. Falling back to gradlew.bat (needs network on first run)."
    $gradleBat = Join-Path $androidDir "gradlew.bat"
}
Write-Host "Using Gradle: $gradleBat"

# 3) Build.
Push-Location $androidDir
try {
    if ($BundleRelease) {
        & $gradleBat bundleRelease
    } else {
        & $gradleBat assembleDebug
    }
    if ($LASTEXITCODE -ne 0) { throw "Gradle build failed" }
} finally { Pop-Location }

if ($BundleRelease) {
    Write-Host "AAB: $androidDir\app\build\outputs\bundle\release\app-release.aab"
} else {
    Write-Host "APK: $androidDir\app\build\outputs\apk\debug\app-debug.apk"
}
