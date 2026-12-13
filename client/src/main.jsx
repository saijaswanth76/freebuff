import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import NativeBridge from './components/NativeBridge';
import { AuthProvider } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';
import { hydrateAuthToken } from './services/api';
import { initNativeUi } from './services/native';
import './index.css';

/* The Android WebView needs the saved JWT before AuthProvider calls
   /api/auth/me. On the website this resolves immediately. */
Promise.all([hydrateAuthToken(), initNativeUi()]).finally(() => {
  ReactDOM.createRoot(document.getElementById('root')).render(
    <React.StrictMode>
      <BrowserRouter>
        <ToastProvider>
          <AuthProvider>
            <NativeBridge />
            <App />
          </AuthProvider>
        </ToastProvider>
      </BrowserRouter>
    </React.StrictMode>
  );
});
