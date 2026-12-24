import { readStaffAccessConfig, type StaffAccessConfig } from './config.ts';

export interface StaffAccess {
  config?: StaffAccessConfig;
  /** A safe reason for the server log. It names variables, never a value or a secret. */
  unavailable?: string;
}

/**
 * Reads the staff settings without taking the public API down. No staff variable means no
 * staff route. A partial or invalid configuration disables staff access only: the server logs
 * the reason and `/staff` answers 503, instead of crashing the public API and the site.
 */
export function resolveStaffAccess(env: NodeJS.ProcessEnv): StaffAccess {
  try {
    const config = readStaffAccessConfig(env);
    return config ? { config } : {};
  } catch (error) {
    return { unavailable: error instanceof Error ? error.message : 'Invalid staff access configuration' };
  }
}
