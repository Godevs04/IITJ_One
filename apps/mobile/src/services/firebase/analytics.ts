/**
 * Analytics service — wraps @react-native-firebase/analytics.
 * All analytics calls are no-ops when disabled or unavailable.
 */

import { isFirebaseReady, isAnalyticsEnabled } from './firebase';

type EventParams = Record<string, string | number | boolean | undefined>;

/** Loads the modular Analytics API together with the default instance. */
async function loadAnalytics() {
  if (!isFirebaseReady() || !isAnalyticsEnabled()) return null;
  try {
    const mod = await import('@react-native-firebase/analytics');
    return { mod, instance: mod.getAnalytics() };
  } catch {
    return null;
  }
}

export async function logScreenView(screenName: string, screenClass?: string): Promise<void> {
  const a = await loadAnalytics();
  if (!a) return;
  try {
    await a.mod.logScreenView(a.instance, {
      screen_name: screenName,
      screen_class: screenClass ?? screenName,
    });
  } catch {
    // Silently ignore
  }
}

export async function logEvent(name: string, params?: EventParams): Promise<void> {
  const a = await loadAnalytics();
  if (!a) return;
  try {
    const clean: Record<string, string | number | boolean> = {};
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        if (v !== undefined) clean[k] = v;
      }
    }
    await a.mod.logEvent(a.instance, name, clean);
  } catch {
    // Silently ignore
  }
}

export async function setUserId(id: string | null): Promise<void> {
  const a = await loadAnalytics();
  if (!a) return;
  try {
    await a.mod.setUserId(a.instance, id);
  } catch {
    // Silently ignore
  }
}

export async function setUserProperty(name: string, value: string | null): Promise<void> {
  const a = await loadAnalytics();
  if (!a) return;
  try {
    await a.mod.setUserProperty(a.instance, name, value);
  } catch {
    // Silently ignore
  }
}

export async function setUserProperties(props: Record<string, string | null>): Promise<void> {
  const a = await loadAnalytics();
  if (!a) return;
  try {
    await a.mod.setUserProperties(a.instance, props);
  } catch {
    // Silently ignore
  }
}

export async function resetAnalytics(): Promise<void> {
  const a = await loadAnalytics();
  if (!a) return;
  try {
    await a.mod.resetAnalyticsData(a.instance);
  } catch {
    // Silently ignore
  }
}
