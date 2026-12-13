import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { App as CapacitorApp } from '@capacitor/app';
import { useAuth, HOME_BY_ROLE } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { notificationsAPI } from '../services/api';
import {
  isNativeApp,
  listenForAppState,
  listenForBackButton,
  listenForPushActions,
  registerForPushNotifications,
  watchNetwork,
} from '../services/native';

/**
 * Native-only behaviour: offline banner, Android back button, push token
 * registration and notification taps. It renders no app navigation on web.
 */
export default function NativeBridge() {
  const { user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [online, setOnline] = useState(() => navigator.onLine);
  const userRef = useRef(user);
  userRef.current = user;

  useEffect(() => watchNetwork(setOnline), []);

  useEffect(
    () =>
      listenForBackButton(() => {
        const dialog = document.querySelector('[role="dialog"]');
        if (dialog) {
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          return;
        }
        if (window.history.state?.idx > 0) window.history.back();
        else CapacitorApp.minimizeApp();
      }),
    []
  );

  useEffect(
    () =>
      listenForAppState((active) => {
        if (active) setOnline(navigator.onLine);
      }),
    []
  );

  /* Ask for notification permission after login, never on first launch. */
  useEffect(() => {
    if (!user || !isNativeApp()) return;
    registerForPushNotifications(
      (token) => notificationsAPI.registerDeviceToken({ token, platform: 'android' }),
      (message) => console.warn('Push is not ready:', message)
    );
  }, [user?._id]);

  /* Tapping a notification opens the most useful authenticated screen. */
  useEffect(() => {
    if (!isNativeApp()) return undefined;
    return listenForPushActions((data) => {
      const currentUser = userRef.current;
      if (!currentUser) return;
      let target = HOME_BY_ROLE[currentUser.role] || '/';
      if (data.assignmentId || data.type === 'ASSIGNMENT') {
        if (currentUser.role === 'VOLUNTEER') target = '/volunteer';
        else if (currentUser.role === 'NGO') target = '/ngo/accepted';
        else if (currentUser.role === 'DONOR') target = '/donor/donations';
        else if (currentUser.role === 'ADMIN') target = '/admin/dispatch';
      } else if (data.relatedDonationId) {
        target = `/?notification=${encodeURIComponent(data.relatedDonationId)}`;
      }
      navigate(target);
      toast.info(data.title || 'FreeBuff notification');
    });
  }, [navigate, toast]);

  if (!isNativeApp() || online) return null;

  return (
    <div className="connectivity-banner" role="status" aria-live="polite">
      No internet connection. Check your network. FreeBuff will reconnect automatically.
    </div>
  );
}
