/**
 * Remote Config service — wraps @react-native-firebase/remote-config.
 * Provides strongly typed getters with defaults.
 * Caches values. App never crashes if Remote Config is unavailable.
 */

import { isFirebaseReady, isNativeBuild } from './firebase';

/** Default values — used when Remote Config is unavailable or keys are missing. */
const DEFAULTS = {
  maintenance_mode: false,
  minimum_supported_version: '1.0.0',
  show_transport_banner: false,
  transport_message: '',
  enable_cravee: true,
  enable_isthara: true,
  enable_new_features: false,
  enable_search: true,
  enable_notifications: true,
  maintenance_message: '',
} as const;

export type RemoteConfigKey = keyof typeof DEFAULTS;
export type RemoteConfigDefaults = typeof DEFAULTS;

let fetched = false;

type RemoteConfigModule = typeof import('@react-native-firebase/remote-config');

/** Modular API + default instance, kept after the first successful fetch for the sync getters. */
let loaded: { mod: RemoteConfigModule; instance: ReturnType<RemoteConfigModule['getRemoteConfig']> } | null = null;

async function loadRemoteConfig() {
  if (!isFirebaseReady() || !isNativeBuild()) return null;
  try {
    const mod = await import('@react-native-firebase/remote-config');
    return { mod, instance: mod.getRemoteConfig() };
  } catch {
    return null;
  }
}

/**
 * Fetch and activate Remote Config values.
 * Safe to call multiple times — uses minimum fetch interval caching.
 * Call once at app startup.
 */
export async function fetchRemoteConfig(): Promise<void> {
  const rc = await loadRemoteConfig();
  if (!rc) return;

  try {
    // The modular API sets defaults and settings through properties (as the
    // Firebase JS SDK does); the native updates are queued ahead of the fetch.
    rc.instance.defaultConfig = { ...DEFAULTS };
    rc.instance.settings = {
      fetchTimeoutMillis: 60000,
      minimumFetchIntervalMillis: __DEV__ ? 0 : 3600000,
    };
    await rc.mod.fetchAndActivate(rc.instance);
    loaded = rc;
    fetched = true;
  } catch {
    // Use cached/default values — never crash
  }
}

/** Get a boolean config value. */
export function getBoolean(key: RemoteConfigKey): boolean {
  if (!fetched || !loaded) return DEFAULTS[key] as boolean;
  try {
    if (!loaded) throw new Error('remote config not loaded');
    return loaded.mod.getBoolean(loaded.instance, key);
  } catch {
    return DEFAULTS[key] as boolean;
  }
}

/** Get a string config value. */
export function getString(key: RemoteConfigKey): string {
  if (!fetched || !loaded) return DEFAULTS[key] as string;
  try {
    if (!loaded) throw new Error('remote config not loaded');
    return loaded.mod.getString(loaded.instance, key);
  } catch {
    return DEFAULTS[key] as string;
  }
}

/** Get a number config value. */
export function getNumber(key: RemoteConfigKey): number {
  if (!fetched || !loaded) return Number(DEFAULTS[key]) || 0;
  try {
    if (!loaded) throw new Error('remote config not loaded');
    return loaded.mod.getNumber(loaded.instance, key);
  } catch {
    return Number(DEFAULTS[key]) || 0;
  }
}

/** Get all current config values (for debugging). */
export function getAllDefaults(): RemoteConfigDefaults {
  return { ...DEFAULTS };
}

/** Check if Remote Config has been fetched successfully. */
export function isRemoteConfigReady(): boolean {
  return fetched;
}
