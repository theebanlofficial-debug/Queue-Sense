import { createClient } from '@supabase/supabase-js';
import { getServerConfig } from './env.js';

let cache = null;

/**
 * Service-role client. Never imported by browser code.
 * It is used for server-side pricing, order writes and payment verification.
 */
export function adminClient() {
  const config = getServerConfig();

  if (!config.supabaseUrl || !config.supabaseServiceRoleKey) {
    const error = new Error('Supabase server credentials are missing. Add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.');
    error.status = 503;
    throw error;
  }

  if (cache && cache.url === config.supabaseUrl && cache.key === config.supabaseServiceRoleKey) {
    return cache.client;
  }

  const client = createClient(config.supabaseUrl, config.supabaseServiceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });

  cache = { url: config.supabaseUrl, key: config.supabaseServiceRoleKey, client };
  return client;
}