import type { LocalExamSnapshot, PublicConfig } from '../types';

const KEYS = {
  API_URL: 'bjbtjb_apps_script_url',
  LANGUAGE: 'bjbtjb_lang',
  THEME: 'bjbtjb_theme',
  DEVICE_ID: 'bjbtjb_device_id',
  ACTIVE_EXAM: 'bjbtjb_active_exam_snapshot',
  SESSION_MARKER: 'bjbtjb_session_alive',
  UNLOCK_TOKENS: 'bjbtjb_unlock_tokens',
  ADMIN_TOKEN: 'bjbtjb_admin_token',
  CACHED_CONFIG: 'bjbtjb_cached_config',
};

export function getStoredApiUrl(): string {
  const fromLocal = safeGet(localStorage, KEYS.API_URL);
  if (fromLocal && fromLocal.trim()) return fromLocal.trim();
  const fromEnv = import.meta.env.VITE_APPS_SCRIPT_URL;
  return fromEnv ? fromEnv.trim() : '';
}

export function setStoredApiUrl(url: string): void {
  const cleaned = url.trim();
  if (!cleaned) {
    safeRemove(localStorage, KEYS.API_URL);
  } else {
    safeSet(localStorage, KEYS.API_URL, cleaned);
  }
}

export function getDeviceId(): string {
  let id = safeGet(localStorage, KEYS.DEVICE_ID);
  if (!id) {
    const rand = typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : 'dev-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
    id = rand;
    safeSet(localStorage, KEYS.DEVICE_ID, id);
  }
  return id;
}

export function getStoredLanguage(): 'kk' | 'ru' {
  const val = safeGet(localStorage, KEYS.LANGUAGE);
  return val === 'ru' ? 'ru' : 'kk';
}

export function setStoredLanguage(lang: 'kk' | 'ru'): void {
  safeSet(localStorage, KEYS.LANGUAGE, lang);
}

export function getStoredTheme(): 'dark' | 'light' {
  const val = safeGet(localStorage, KEYS.THEME);
  return val === 'dark' ? 'dark' : 'light';
}

export function setStoredTheme(theme: 'dark' | 'light'): void {
  safeSet(localStorage, KEYS.THEME, theme);
}

export function saveExamSnapshot(snapshot: LocalExamSnapshot): void {
  safeSet(localStorage, KEYS.ACTIVE_EXAM, JSON.stringify(snapshot));
  safeSet(sessionStorage, KEYS.SESSION_MARKER, snapshot.attempt.attemptId);
}

export function loadExamSnapshot(): LocalExamSnapshot | null {
  const raw = safeGet(localStorage, KEYS.ACTIVE_EXAM);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as LocalExamSnapshot;
  } catch {
    return null;
  }
}

export function clearExamSnapshot(): void {
  safeRemove(localStorage, KEYS.ACTIVE_EXAM);
  safeRemove(sessionStorage, KEYS.SESSION_MARKER);
}

export function getSessionMarker(): string | null {
  return safeGet(sessionStorage, KEYS.SESSION_MARKER);
}

export function saveUnlockToken(assessmentType: 'BJB' | 'TJB', token: string): void {
  const map = getUnlockTokens();
  map[assessmentType] = token;
  safeSet(sessionStorage, KEYS.UNLOCK_TOKENS, JSON.stringify(map));
}

export function getUnlockToken(assessmentType: 'BJB' | 'TJB'): string {
  const map = getUnlockTokens();
  return map[assessmentType] || '';
}

function getUnlockTokens(): Record<string, string> {
  const raw = safeGet(sessionStorage, KEYS.UNLOCK_TOKENS);
  if (!raw) return {};
  try {
    return JSON.parse(raw) as Record<string, string>;
  } catch {
    return {};
  }
}

export function getAdminToken(): string {
  return safeGet(sessionStorage, KEYS.ADMIN_TOKEN) || '';
}

export function setAdminToken(token: string): void {
  if (!token) safeRemove(sessionStorage, KEYS.ADMIN_TOKEN);
  else safeSet(sessionStorage, KEYS.ADMIN_TOKEN, token);
}

export function getCachedPublicConfig(): PublicConfig | null {
  const raw = safeGet(localStorage, KEYS.CACHED_CONFIG);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as PublicConfig;
  } catch {
    return null;
  }
}

export function setCachedPublicConfig(config: PublicConfig): void {
  safeSet(localStorage, KEYS.CACHED_CONFIG, JSON.stringify(config));
}

function safeGet(store: Storage, key: string): string | null {
  try {
    return store.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(store: Storage, key: string, value: string): void {
  try {
    store.setItem(key, value);
  } catch {
    // Storage quota or privacy mode fallback
  }
}

function safeRemove(store: Storage, key: string): void {
  try {
    store.removeItem(key);
  } catch {
    // Ignore
  }
}
