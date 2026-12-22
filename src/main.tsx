import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import {ErrorBoundary} from './components/common/ErrorBoundary.tsx';
import {
  APP_BUILD_ID,
  purgeStaleBrowserCaches,
  syncBuildCacheAndThemeStorage,
} from './utils/cacheVersion.ts';
import './index.css';

// Run synchronously before React mounts so stale legacy theme keys and outdated
// cached payloads from older deploys are cleared prior to initial render.
syncBuildCacheAndThemeStorage();

const SW_RELOAD_SESSION_KEY = 'masjid_sw_reloaded_build';

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  let hadController = Boolean(navigator.serviceWorker.controller);
  let swRegistration: ServiceWorkerRegistration | undefined;

  const checkForSwUpdate = () => {
    if (swRegistration) {
      swRegistration.update().catch(() => {});
      return;
    }
    navigator.serviceWorker
      .getRegistration()
      .then((reg) => {
        swRegistration = reg;
        return reg?.update();
      })
      .catch(() => {});
  };

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) {
      hadController = true;
      return;
    }
    try {
      if (window.sessionStorage.getItem(SW_RELOAD_SESSION_KEY) === APP_BUILD_ID) {
        return;
      }
      window.sessionStorage.setItem(SW_RELOAD_SESSION_KEY, APP_BUILD_ID);
    } catch {
      // Proceed even if sessionStorage is unavailable
    }
    window.location.reload();
  });

  const updateSW = registerSW({
    immediate: true,
    onRegisteredSW(_swUrl, registration) {
      swRegistration = registration;
      if (registration) {
        registration.update().catch(() => {});
      }
    },
    onNeedRefresh() {
      void purgeStaleBrowserCaches(APP_BUILD_ID);
      void updateSW(true);
    },
  });

  window.addEventListener('load', checkForSwUpdate);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      checkForSwUpdate();
    }
  });
  window.setInterval(checkForSwUpdate, 1000 * 60 * 15);
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);
