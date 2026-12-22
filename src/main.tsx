import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import { HDOSRuntimeBoundary } from './components/layout/HDOSRuntimeBoundary';
import './index.css';

// Apply a conservative visual profile only on devices with limited hardware.
// This changes presentation effects, not business logic, data, permissions, or sync.
const hdosNavigator = navigator as Navigator & { deviceMemory?: number };
const hdosCoreCount = Number(navigator.hardwareConcurrency || 0);
const hdosMemoryGb = Number(hdosNavigator.deviceMemory || 0);
const hdosCoarsePointer = window.matchMedia('(pointer: coarse)').matches;
const hdosLowEndDevice =
  // Treat touch-first phones as constrained devices by default: Android browsers
  // often hide deviceMemory or report optimistic CPU counts on entry-level phones.
  hdosCoarsePointer ||
  (hdosMemoryGb > 0 && hdosMemoryGb <= 8) ||
  (hdosCoreCount > 0 && hdosCoreCount <= 6);
document.documentElement.classList.toggle('hdos-low-end', hdosLowEndDevice);

// Cache the mobile-first application shell for offline reopening. API requests
// remain network-only; only same-origin app assets are handled by the worker.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, {
      updateViaCache: 'none',
    }).catch(error => {
      console.warn('[HDOS PWA] Service worker registration failed.', error);
    });
  }, { once: true });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <HDOSRuntimeBoundary scope="application"><App /></HDOSRuntimeBoundary>
  </StrictMode>,
);
