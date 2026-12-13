import { Capacitor, registerPlugin } from '@capacitor/core';
import { App } from '@capacitor/app';
import { AppLauncher } from '@capacitor/app-launcher';
import { Browser } from '@capacitor/browser';
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import { Geolocation } from '@capacitor/geolocation';
import { Keyboard, KeyboardResize } from '@capacitor/keyboard';
import { Network } from '@capacitor/network';
import { Preferences } from '@capacitor/preferences';
import { PushNotifications } from '@capacitor/push-notifications';
import { StatusBar, Style } from '@capacitor/status-bar';

/** True only inside the Capacitor Android/iOS shell, never on the website. */
export const isNativeApp = () => Capacitor.isNativePlatform();

const BackgroundGeolocation = registerPlugin('BackgroundGeolocation');
const PUSH_TOKEN_KEY = 'cfds_push_token';
let backgroundWatcher = null;
let pushListenersReady = false;

/** Applies native shell styling once, before React renders the first screen. */
export async function initNativeUi() {
  if (!isNativeApp()) return;
  document.documentElement.classList.add('native-app');

  await Promise.allSettled([
    StatusBar.setStyle({ style: Style.Dark }),
    StatusBar.setBackgroundColor({ color: '#ffffff' }),
    StatusBar.setOverlaysWebView({ overlay: false }),
    Keyboard.setResizeMode({ mode: KeyboardResize.Body }),
  ]);
}

/** Subscribes to native network changes and browser online/offline events. */
export function watchNetwork(onChange) {
  let nativeHandle;
  let active = true;

  const emit = (connected) => {
    if (active) onChange(Boolean(connected));
  };

  if (isNativeApp()) {
    Network.addListener('networkStatusChange', (status) => emit(status.connected)).then((handle) => {
      nativeHandle = handle;
    });
  }

  const onOnline = () => emit(true);
  const onOffline = () => emit(false);
  window.addEventListener('online', onOnline);
  window.addEventListener('offline', onOffline);
  emit(navigator.onLine);

  return () => {
    active = false;
    nativeHandle?.remove();
    window.removeEventListener('online', onOnline);
    window.removeEventListener('offline', onOffline);
  };
}

/** Android hardware back button: close a dialog, go back, or minimise the app. */
export function listenForBackButton(onBack) {
  if (!isNativeApp()) return () => {};
  let handle;
  let disposed = false;
  App.addListener('backButton', () => onBack()).then((item) => {
    handle = item;
    if (disposed) handle.remove();
  });
  return () => {
    disposed = true;
    handle?.remove();
  };
}

export function listenForAppState(onChange) {
  if (!isNativeApp()) return () => {};
  let handle;
  let disposed = false;
  App.addListener('appStateChange', (state) => onChange(state.isActive)).then((item) => {
    handle = item;
    if (disposed) handle.remove();
  });
  return () => {
    disposed = true;
    handle?.remove();
  };
}

/** Opens an external URL (privacy policy, store page, map fallback). */
export async function openExternal(url) {
  if (!url) return;
  if (isNativeApp()) {
    await Browser.open({ url });
    return;
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

/** Opens turn-by-turn navigation in Google Maps when possible. */
export async function openNavigation(lat, lng, label = '') {
  const latitude = Number(lat);
  const longitude = Number(lng);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return;

  const webUrl = `https://www.google.com/maps/dir/?api=1&destination=${latitude},${longitude}&travelmode=driving`;
  if (isNativeApp()) {
    try {
      const nativeUrl = `google.navigation:q=${latitude},${longitude}&mode=d`;
      const canOpen = await AppLauncher.canOpenUrl({ url: nativeUrl });
      if (canOpen.value) {
        await AppLauncher.openUrl({ url: nativeUrl });
        return;
      }
    } catch {
      // Fall back to the browser map below.
    }
  }
  await openExternal(webUrl);
  if (label) console.info(`Opening navigation to ${label}`);
}

/** Returns one GPS fix with native permission handling and a browser fallback. */
export async function getCurrentCoordinates() {
  if (isNativeApp()) {
    const permission = await Geolocation.checkPermissions();
    if (permission.location === 'denied') throw new Error('Location permission was denied.');
    if (permission.location === 'prompt') {
      const asked = await Geolocation.requestPermissions({ permissions: ['location'] });
      if (asked.location === 'denied') throw new Error('Location permission was denied.');
    }
    const position = await Geolocation.getCurrentPosition({
      enableHighAccuracy: true,
      timeout: 20000,
      maximumAge: 3000,
    });
    return position.coords;
  }

  if (!navigator.geolocation) throw new Error('This device does not support GPS.');
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      (position) => resolve(position.coords),
      () => reject(new Error('Location permission was denied or no fix was available.')),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 3000 }
    );
  });
}

/**
 * Starts the Android foreground-service location watcher. It keeps sending
 * points while the app is in the background and shows the required ongoing
 * notification. Call stopBackgroundLocation when the volunteer goes offline.
 */
export async function startBackgroundLocation(onLocation, onError) {
  if (!isNativeApp() || backgroundWatcher !== null) return Boolean(backgroundWatcher);

  try {
    backgroundWatcher = await BackgroundGeolocation.addWatcher(
      {
        backgroundTitle: 'FreeBuff delivery tracking',
        backgroundMessage: 'You are online. Tap to open FreeBuff or stop tracking.',
        requestPermissions: true,
        stale: false,
        distanceFilter: 20,
      },
      (location, error) => {
        if (error) {
          onError?.(error.code === 'NOT_AUTHORIZED' ? 'Background location permission was denied.' : error.message);
          return;
        }
        if (location) {
          onLocation({
            latitude: location.latitude,
            longitude: location.longitude,
            accuracy: location.accuracy,
            speed: location.speed,
            heading: location.bearing,
          });
        }
      }
    );
    return true;
  } catch (error) {
    backgroundWatcher = null;
    onError?.(error?.message || 'Could not start background location.');
    return false;
  }
}

export async function stopBackgroundLocation() {
  if (backgroundWatcher === null) return;
  try {
    await BackgroundGeolocation.removeWatcher({ id: backgroundWatcher });
  } catch {
    // The watcher may already be gone after an app restart.
  }
  backgroundWatcher = null;
}

/** Takes a photo and returns a File that the existing upload API accepts. */
export async function takePhotoForUpload() {
  const photo = await Camera.getPhoto({
    quality: 80,
    width: 1600,
    correctOrientation: true,
    allowEditing: false,
    resultType: CameraResultType.Uri,
    source: CameraSource.Camera,
  });
  const response = await fetch(photo.webPath);
  const blob = await response.blob();
  const extension = blob.type === 'image/png' ? 'png' : 'jpg';
  return new File([blob], `freebuff-${Date.now()}.${extension}`, { type: blob.type || 'image/jpeg' });
}

/** Registers the FCM token once per session and reports it to the backend. */
export async function registerForPushNotifications(onToken, onError) {
  if (!isNativeApp()) return false;

  try {
    if (Capacitor.getPlatform() === 'android') {
      await PushNotifications.createChannel({
        id: 'freebuff_delivery',
        name: 'Delivery updates',
        description: 'New offers, pickups and delivery status changes',
        importance: 5,
        visibility: 1,
        vibration: true,
      }).catch(() => {});
    }

    const permission = await PushNotifications.checkPermissions();
    const result = permission.receive === 'prompt' ? await PushNotifications.requestPermissions() : permission;
    if (result.receive !== 'granted') return false;

    if (!pushListenersReady) {
      pushListenersReady = true;
      await PushNotifications.addListener('registration', async (token) => {
        if (!token?.value) return;
        await Preferences.set({ key: PUSH_TOKEN_KEY, value: token.value });
        try {
          await onToken?.(token.value);
        } catch (error) {
          console.warn('[push] token registration failed:', error?.message);
        }
      });
      await PushNotifications.addListener('registrationError', (error) => {
        console.warn('[push] Firebase registration failed:', error?.error);
        onError?.(error?.error);
      });
    }

    await PushNotifications.register();
    return true;
  } catch (error) {
    console.warn('[push] push setup failed:', error?.message);
    onError?.(error?.message);
    return false;
  }
}

export function listenForPushActions(onNotification) {
  if (!isNativeApp()) return () => {};
  const handles = [];
  let disposed = false;

  Promise.all([
    PushNotifications.addListener('pushNotificationActionPerformed', (event) => {
      onNotification?.(event.notification?.data || {});
    }),
    PushNotifications.addListener('pushNotificationReceived', (event) => {
      onNotification?.(event.data || {});
    }),
  ]).then((registered) => {
    if (disposed) registered.forEach((handle) => handle.remove());
    else handles.push(...registered);
  });

  return () => {
    disposed = true;
    handles.forEach((handle) => handle.remove());
  };
}

export async function getStoredPushToken() {
  const { value } = await Preferences.get({ key: PUSH_TOKEN_KEY });
  return value || null;
}

export async function clearStoredPushToken() {
  await Preferences.remove({ key: PUSH_TOKEN_KEY });
}
