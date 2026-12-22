import { useEffect, useState } from 'react';
import { api } from './api.js';

const STORAGE_KEY = 'snackify:ui-theme';
const CHANGE_EVENT = 'snackify:theme-change';
// Same roles the backend accepts on PATCH /api/cafeteria/theme.
const MANAGER_ROLES = ['leadership', 'admin', 'facility_manager'];

export function canManageUiTheme(profile) {
  return MANAGER_ROLES.includes(profile?.role);
}

function currentTheme() {
  return document.documentElement.getAttribute('data-theme') === 'christmas' ? 'christmas' : 'default';
}

function applyTheme(theme) {
  const next = theme === 'christmas' ? 'christmas' : 'default';
  if (next === 'christmas') document.documentElement.setAttribute('data-theme', 'christmas');
  else document.documentElement.removeAttribute('data-theme');
  try {
    localStorage.setItem(STORAGE_KEY, next);
  } catch {}
  window.dispatchEvent(new CustomEvent(CHANGE_EVENT, { detail: { theme: next } }));
}

/** Save the theme for everyone and update this page immediately. */
export async function saveUiTheme(theme) {
  const saved = await api.setUiTheme(theme);
  applyTheme(saved?.theme);
}

/** Current app-wide theme; refreshed from the server when the component mounts. */
export function useUiTheme() {
  const [theme, setTheme] = useState(currentTheme);
  useEffect(() => {
    const onChange = (e) => setTheme(e.detail.theme);
    window.addEventListener(CHANGE_EVENT, onChange);
    api.getUiTheme().then((d) => applyTheme(d?.theme)).catch(() => {});
    return () => window.removeEventListener(CHANGE_EVENT, onChange);
  }, []);
  return theme;
}
