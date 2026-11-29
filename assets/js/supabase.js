import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm';

export class SetupError extends Error {
  constructor(message, detail = '') {
    super(message);
    this.name = 'SetupError';
    this.detail = detail;
  }
}

let configPromise = null;
let client = null;

export function loadConfig({ force = false } = {}) {
  if (configPromise && !force) return configPromise;

  configPromise = fetch('/api/config', { headers: { Accept: 'application/json' } })
    .then(async (res) => {
      if (!res.ok) throw new Error(`Config request failed (${res.status})`);
      return res.json();
    })
    .catch((error) => {
      configPromise = null;
      throw new SetupError(
        'The QueueSense API is not reachable.',
        `${error.message}. Start the project with "npx vercel dev" instead of opening the HTML files directly.`
      );
    });

  return configPromise;
}

export async function getSupabase() {
  if (client) return client;

  const config = await loadConfig();
  if (!config.configured || !config.supabaseUrl || !config.supabaseAnonKey) {
    throw new SetupError(
      'Supabase is not configured yet.',
      'Add SUPABASE_URL and SUPABASE_ANON_KEY to your environment variables and restart the dev server.'
    );
  }

  client = createClient(config.supabaseUrl, config.supabaseAnonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false
    }
  });

  return client;
}

export async function fetchPublicConfig() {
  return loadConfig();
}

export async function callApi(path, { method = 'GET', body } = {}) {
  const response = await fetch(path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined
  });

  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const error = new Error(payload?.error || `Request failed (${response.status})`);
    error.status = response.status;
    error.payload = payload;
    throw error;
  }

  return payload;
}