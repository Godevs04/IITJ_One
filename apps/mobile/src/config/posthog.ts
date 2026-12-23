import PostHog from 'posthog-react-native';
import Constants from 'expo-constants';

const projectToken = Constants.expoConfig?.extra?.posthogProjectToken as string | undefined;
const host = (Constants.expoConfig?.extra?.posthogHost as string) || 'https://eu.i.posthog.com';
const isPostHogConfigured = Boolean(projectToken && projectToken !== 'phc_your_project_token_here');

if (__DEV__) {
  console.log('PostHog config:', {
    projectToken: projectToken ? 'SET' : 'NOT SET',
    host,
    isConfigured: isPostHogConfigured,
  });
}

if (!isPostHogConfigured) {
  console.warn(
    'PostHog project token not configured. Analytics will be disabled. ' +
      'Set POSTHOG_PROJECT_TOKEN in your .env file to enable analytics.',
  );
}

export const posthog = new PostHog(projectToken || 'placeholder_key', {
  host,
  // Off in development builds: when the phone can't reach PostHog (offline, DNS, ad-blocking Wi-Fi) the SDK logs
  // "Error while flushing PostHog / network error" via console.error, which shows as a red error screen in dev.
  disabled: !isPostHogConfigured || __DEV__,
  captureAppLifecycleEvents: true,
  flushAt: 20,
  flushInterval: 10000,
  maxBatchSize: 100,
  maxQueueSize: 1000,
  preloadFeatureFlags: true,
  sendFeatureFlagEvent: true,
  featureFlagsRequestTimeoutMs: 10000,
  requestTimeout: 10000,
  fetchRetryCount: 3,
  fetchRetryDelay: 3000,
});
