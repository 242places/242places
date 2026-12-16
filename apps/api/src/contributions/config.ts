import { Pool } from 'pg';
import type { ContributionOptions } from './routes.ts';
import { postgresContributions } from './store.ts';

export function contributionAccess(env: NodeJS.ProcessEnv): {
  options?: ContributionOptions;
  close?: () => Promise<void>;
  invalid?: boolean;
} {
  const connectionString = env.CONTRIBUTIONS_DATABASE_URL;
  const receiptSecret = env.CONTRIBUTIONS_RECEIPT_SECRET;
  if (connectionString === undefined && receiptSecret === undefined) return {};
  if (!connectionString || !/^postgres(?:ql)?:\/\//.test(connectionString) ||
    !receiptSecret || !/^[a-f\d]{64}$/i.test(receiptSecret)) return { invalid: true };
  try {
    const url = new URL(connectionString);
    if (!url.hostname || url.pathname.length < 2) return { invalid: true };
  } catch {
    return { invalid: true };
  }
  const pool = new Pool({ connectionString, max: 3, connectionTimeoutMillis: 3000 });
  pool.on('error', () => console.warn('Contribution database connection closed'));
  return { options: { store: postgresContributions(pool), receiptSecret }, close: () => pool.end() };
}
