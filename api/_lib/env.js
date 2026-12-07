export function getServerConfig() {
  const supabaseUrl = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const supabaseAnonKey = (process.env.SUPABASE_ANON_KEY || '').trim();
  const supabaseServiceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const razorpayKeyId = (process.env.RAZORPAY_KEY_ID || '').trim();
  const razorpayKeySecret = (process.env.RAZORPAY_KEY_SECRET || '').trim();
  const deviceApiKey = (process.env.DEVICE_API_KEY || '').trim();

  let taxRate = Number(process.env.TAX_RATE ?? 0.05);
  if (!Number.isFinite(taxRate) || taxRate < 0 || taxRate > 0.5) taxRate = 0.05;

  return {
    supabaseUrl,
    supabaseAnonKey,
    supabaseServiceRoleKey,
    razorpayKeyId,
    razorpayKeySecret,
    deviceApiKey,
    taxRate
  };
}

export function normalizePhone(input = '') {
  let digits = String(input).replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  return digits;
}