import { useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { Capacitor } from '@capacitor/core';
import { getAuthToken } from './api';

/**
 * One authenticated Socket.IO connection per browser tab.
 *
 * The JWT is sent in the handshake (not the URL), and the server decides which
 * private rooms the socket may join. In local development Vite proxies
 * /socket.io to Express; in production set VITE_SOCKET_URL to the Render API.
 */
const NATIVE = Capacitor.isNativePlatform();
const NATIVE_API_BASE = (
  import.meta.env.VITE_NATIVE_API_BASE_URL || 'https://food-donation-34al.onrender.com'
)
  .trim()
  .replace(/\/$/, '');
const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/$/, '');
const EXPLICIT_SOCKET_URL = (import.meta.env.VITE_SOCKET_URL || '').trim().replace(/\/$/, '');
const SOCKET_URL = NATIVE
  ? NATIVE_API_BASE
  : EXPLICIT_SOCKET_URL || API_BASE || window.location.origin;
const SOCKET_PATH = import.meta.env.VITE_SOCKET_PATH || '/socket.io';

let socket = null;

export const getSocket = () => {
  const token = getAuthToken();
  if (!token) return null;

  if (!socket) {
    socket = io(SOCKET_URL, {
      path: SOCKET_PATH,
      auth: { token },
      withCredentials: true,
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: 12,
      reconnectionDelay: 800,
      reconnectionDelayMax: 5000,
    });
  } else {
    socket.auth = { token };
    if (!socket.connected) socket.connect();
  }
  return socket;
};

export const disconnectSocket = () => {
  if (socket) {
    socket.disconnect();
    socket = null;
  }
};

/** Subscribes to one server event for the lifetime of the component. */
export function useRealtimeEvent(event, handler) {
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  useEffect(() => {
    const active = getSocket();
    if (!active) return undefined;
    const listener = (...args) => handlerRef.current?.(...args);
    active.on(event, listener);
    return () => active.off(event, listener);
  }, [event]);
}

/** Shows whether the live channel is connected (for the status pill). */
export function useRealtimeStatus() {
  const [status, setStatus] = useState('connecting');
  useEffect(() => {
    const active = getSocket();
    if (!active) {
      setStatus('offline');
      return undefined;
    }
    const onConnect = () => setStatus('connected');
    const onDisconnect = () => setStatus('disconnected');
    const onError = () => setStatus('error');
    active.on('connect', onConnect);
    active.on('disconnect', onDisconnect);
    active.on('connect_error', onError);
    setStatus(active.connected ? 'connected' : 'connecting');
    return () => {
      active.off('connect', onConnect);
      active.off('disconnect', onDisconnect);
      active.off('connect_error', onError);
    };
  }, []);
  return status;
}
