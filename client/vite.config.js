import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// The dev server proxies /api and /uploads to the Express backend so the
// browser talks to a single origin (this keeps httpOnly cookies simple).
// Set VITE_API_BASE_URL to call the API directly on another origin instead.
// Local development talks to the local Express API (server/, port 5000) so the
// seeded MongoDB data and the admin panel work end to end. Override the target
// with VITE_PROXY_TARGET when you want to point the dev UI at another API.
const proxyTarget = process.env.VITE_PROXY_TARGET || 'http://127.0.0.1:5000';

// `vite preview` serves the built site. It inherits the dev proxy above, which
// points at the local Express API and fails with a 500 when that server is not
// running. Production sends /api and /uploads to the hosted API (vercel.json),
// so the preview uses the same origin and behaves like the deployed site.
const previewProxyTarget =
  process.env.VITE_PROXY_TARGET || 'https://food-donation-34al.onrender.com';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      '/api': { target: proxyTarget, changeOrigin: true, secure: false },
      '/uploads': { target: proxyTarget, changeOrigin: true, secure: false },
      // Socket.IO needs the websocket upgrade through the dev proxy.
      '/socket.io': { target: proxyTarget, changeOrigin: true, secure: false, ws: true },
    },
  },
  preview: {
    proxy: {
      '/api': { target: previewProxyTarget, changeOrigin: true },
      '/uploads': { target: previewProxyTarget, changeOrigin: true },
    },
  },
});
