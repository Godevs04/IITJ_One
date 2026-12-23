/**
 * Crashlytics service — wraps @react-native-firebase/crashlytics.
 * All calls are no-ops when disabled or unavailable.
 */

import { isFirebaseReady, isCrashlyticsEnabled } from './firebase';

/** Loads the modular Crashlytics API together with the default instance. */
async function loadCrashlytics() {
  if (!isFirebaseReady() || !isCrashlyticsEnabled()) return null;
  try {
    const mod = await import('@react-native-firebase/crashlytics');
    return { mod, instance: mod.getCrashlytics() };
  } catch {
    return null;
  }
}

/** Record a non-fatal error (handled exception). */
export async function recordError(error: Error, context?: string): Promise<void> {
  const c = await loadCrashlytics();
  if (!c) return;
  try {
    if (context) {
      c.mod.log(c.instance, context);
    }
    c.mod.recordError(c.instance, error);
  } catch {
    // Never crash because of Crashlytics
  }
}

/** Log a message (breadcrumb) to Crashlytics. */
export async function log(message: string): Promise<void> {
  const c = await loadCrashlytics();
  if (!c) return;
  try {
    c.mod.log(c.instance, message);
  } catch {
    // Silently ignore
  }
}

/** Set a custom key-value pair that appears in crash reports. */
export async function setAttribute(key: string, value: string): Promise<void> {
  const c = await loadCrashlytics();
  if (!c) return;
  try {
    await c.mod.setAttribute(c.instance, key, value);
  } catch {
    // Silently ignore
  }
}

/** Set multiple custom attributes at once. */
export async function setAttributes(attrs: Record<string, string>): Promise<void> {
  const c = await loadCrashlytics();
  if (!c) return;
  try {
    await c.mod.setAttributes(c.instance, attrs);
  } catch {
    // Silently ignore
  }
}

/** Set the user identifier for crash reports (anonymous). */
export async function setUserId(id: string): Promise<void> {
  const c = await loadCrashlytics();
  if (!c) return;
  try {
    await c.mod.setUserId(c.instance, id);
  } catch {
    // Silently ignore
  }
}

/** Force a test crash (development only). */
export async function testCrash(): Promise<void> {
  const c = await loadCrashlytics();
  if (!c) return;
  c.mod.crash(c.instance);
}
