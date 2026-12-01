import * as Sentry from '@sentry/react';

/**
 * Initializes Sentry browser monitoring only when VITE_SENTRY_DSN is set.
 * Disabled by default in local/unconfigured environments.
 */
export function initSentry(): void {
  const dsn = import.meta.env.VITE_SENTRY_DSN;
  if (!dsn) {
    return;
  }

  Sentry.init({
    dsn,
  });
}
