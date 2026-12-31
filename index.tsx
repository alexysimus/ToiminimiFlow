import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import App from './App';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

const root = ReactDOM.createRoot(rootElement);
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

// Register Service Worker for offline PWA functionality (production builds only).
// Kept in bundled JS instead of an inline <script> so strict CSP (script-src 'self') holds.
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').then((registration) => {
      console.log('Toiminimi Flow ServiceWorker registered with scope:', registration.scope);
    }).catch((err) => {
      console.warn('ServiceWorker registration skipped:', err);
    });
  });
}
