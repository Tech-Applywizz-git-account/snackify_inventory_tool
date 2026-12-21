const RELOAD_KEY = 'snackify.asset-reload';
const CHECK_MS = 60_000;

function currentAsset() {
  const script = document.querySelector('script[type="module"][src*="/assets/"]');
  return normalizeAsset(script?.getAttribute('src') || '');
}

function normalizeAsset(src) {
  if (!src) return '';
  try {
    return new URL(src, window.location.origin).pathname;
  } catch {
    return src;
  }
}

function assetFromHtml(html) {
  const match = String(html || '').match(/src="(\/assets\/[^"]+\.js)"/);
  return match?.[1] || '';
}

function userIsBusy() {
  const active = document.activeElement;
  if (active && ['INPUT', 'TEXTAREA', 'SELECT'].includes(active.tagName)) return true;
  return Boolean(document.querySelector('[aria-labelledby="meal-review-title"]'));
}

async function latestAsset() {
  const res = await fetch(`/index.html?updated=${Date.now()}`, {
    cache: 'no-store',
    headers: { 'Cache-Control': 'no-cache' },
  });
  if (!res.ok) return '';
  return assetFromHtml(await res.text());
}

function reloadForAsset(latest) {
  if (!latest) return;
  if (sessionStorage.getItem(RELOAD_KEY) === latest) return;
  sessionStorage.setItem(RELOAD_KEY, latest);
  const url = new URL(window.location.href);
  url.searchParams.set('_fresh', String(Date.now()));
  window.location.replace(url.pathname + url.search + url.hash);
}

export function serviceWorkerUrl() {
  const asset = currentAsset();
  const version = asset.split('/').pop();
  return version ? `/sw.js?v=${encodeURIComponent(version)}` : '/sw.js';
}

export function startAppUpdateChecks() {
  let pendingAsset = '';
  let timer = null;

  async function check() {
    try {
      const current = currentAsset();
      if (!current) return;
      const latest = pendingAsset || (await latestAsset());
      if (!latest || current === latest) {
        pendingAsset = '';
        return;
      }
      if (userIsBusy()) {
        pendingAsset = latest;
        return;
      }
      reloadForAsset(latest);
    } catch {
      /* A failed version check must never block the app. */
    }
  }

  function onVisible() {
    if (document.visibilityState === 'visible') check();
  }

  function onFocusOut() {
    if (pendingAsset) check();
  }

  check();
  timer = window.setInterval(check, CHECK_MS);
  document.addEventListener('visibilitychange', onVisible);
  document.addEventListener('focusout', onFocusOut);
  window.addEventListener('focus', check);
  window.addEventListener('pageshow', onVisible);

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      check();
    });
    navigator.serviceWorker.addEventListener('message', (event) => {
      if (event.data?.type === 'snackify-app-updated') check();
    });
  }

  return () => {
    window.clearInterval(timer);
    document.removeEventListener('visibilitychange', onVisible);
    document.removeEventListener('focusout', onFocusOut);
    window.removeEventListener('focus', check);
    window.removeEventListener('pageshow', onVisible);
  };
}
