import { getServerConfig } from './env.js';
import { ApiError } from './http.js';

const API_BASE = 'https://api.razorpay.com/v1';

async function razorpayRequest(path, { method = 'GET', body } = {}) {
  const config = getServerConfig();
  if (!config.razorpayKeyId || !config.razorpayKeySecret) {
    throw new ApiError(503, 'Online payments are not configured. Add your Razorpay test keys.');
  }

  const auth = Buffer.from(`${config.razorpayKeyId}:${config.razorpayKeySecret}`).toString('base64');
  const response = await fetch(`${API_BASE}${path}`, {
    method,
    headers: {
      Authorization: `Basic ${auth}`,
      'Content-Type': 'application/json'
    },
    body: body ? JSON.stringify(body) : undefined
  });

  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    const description = data?.error?.description || `Razorpay request failed (${response.status}).`;
    console.error('[razorpay]', response.status, description);
    throw new ApiError(502, description);
  }

  return data;
}

export function createRazorpayOrder({ amount, receipt, notes }) {
  return razorpayRequest('/orders', {
    method: 'POST',
    body: {
      amount,
      currency: 'INR',
      receipt,
      notes,
      payment_capture: 1
    }
  });
}

export function fetchPayment(paymentId) {
  return razorpayRequest(`/payments/${encodeURIComponent(paymentId)}`);
}

export function capturePayment(paymentId, { amount, currency = 'INR' }) {
  return razorpayRequest(`/payments/${encodeURIComponent(paymentId)}/capture`, {
    method: 'POST',
    body: { amount, currency }
  });
}