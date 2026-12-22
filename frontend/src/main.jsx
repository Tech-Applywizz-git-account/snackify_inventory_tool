import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import { serviceWorkerUrl, startAppUpdateChecks } from './lib/appUpdate.js';
import './index.css';

// Reuse the last known theme so the login page matches it before sign-in.
try {
  if (localStorage.getItem('snackify:ui-theme') === 'default') {
    document.documentElement.removeAttribute('data-theme');
  }
} catch {}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>
);

startAppUpdateChecks();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register(serviceWorkerUrl(), { updateViaCache: 'none' })
      .then((reg) => {
        console.log('[SW] Registered successfully:', reg.scope);
        reg.update().catch(() => {});
        window.setInterval(() => {
          reg.update().catch(() => {});
        }, 60_000);
      })
      .catch((err) => console.error('[SW] Registration failed:', err));
  });
}
