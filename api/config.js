import { getServerConfig } from './_lib/env.js';
import { sendJson } from './_lib/http.js';

export default function handler(req, res) {
  if (req.method !== 'GET') {
    return sendJson(res, 405, { error: 'Method not allowed.' });
  }

  const config = getServerConfig();
  const supabaseReady = Boolean(config.supabaseUrl && config.supabaseAnonKey);
  const paymentsReady = Boolean(
    supabaseReady && config.supabaseServiceRoleKey && config.razorpayKeyId && config.razorpayKeySecret
  );

  sendJson(res, 200, {
    configured: supabaseReady,
    supabaseUrl: config.supabaseUrl || null,
    supabaseAnonKey: config.supabaseAnonKey || null,
    razorpayKeyId: config.razorpayKeyId || null,
    paymentsEnabled: paymentsReady,
    taxRate: config.taxRate,
    currency: 'INR'
  });
}