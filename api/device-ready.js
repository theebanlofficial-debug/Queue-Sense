import { timingSafeEqual } from 'node:crypto';
import { withApi, requireMethod, sendJson, ApiError, readJsonBody } from './_lib/http.js';
import { adminClient } from './_lib/supabase.js';
import { getServerConfig } from './_lib/env.js';

const BILL_RE = /^QS-\d{8}-\d{4,}$/;

export default withApi(async (req, res) => {
  requireMethod(req, 'POST');

  const config = getServerConfig();
  if (!config.supabaseServiceRoleKey || !config.deviceApiKey) {
    throw new ApiError(503, 'Hardware endpoint is not configured on this deployment.');
  }

  const body = await readJsonBody(req);
  const deviceKey = String(body.deviceKey || '').trim();
  const billNumber = String(body.billNumber || '').trim().toUpperCase();

  if (!BILL_RE.test(billNumber)) {
    throw new ApiError(400, 'Enter a valid bill number (for example QS-20261206-0001).');
  }

  const keyBuffer = Buffer.from(deviceKey);
  const expectedBuffer = Buffer.from(config.deviceApiKey);
  if (
    !deviceKey ||
    keyBuffer.length !== expectedBuffer.length ||
    !timingSafeEqual(keyBuffer, expectedBuffer)
  ) {
    throw new ApiError(401, 'Invalid device key.');
  }

  const db = adminClient();

  const { data: order, error } = await db
    .from('orders')
    .select('id, bill_number, order_status, payment_status, updated_at')
    .eq('bill_number', billNumber)
    .maybeSingle();

  if (error) throw error;
  if (!order) throw new ApiError(404, 'No order matches that bill number.');

  if (order.order_status === 'READY') {
    return sendJson(res, 200, {
      order: {
        bill_number: order.bill_number,
        order_status: order.order_status,
        payment_status: order.payment_status,
        updated_at: order.updated_at
      }
    });
  }

  if (order.order_status !== 'PREPARING') {
    throw new ApiError(
      409,
      `Order ${order.bill_number} is ${order.order_status}. Only PREPARING orders can be marked READY by the device.`
    );
  }

  const { data: updated, error: updateError } = await db
    .from('orders')
    .update({ order_status: 'READY' })
    .eq('id', order.id)
    .eq('order_status', 'PREPARING')
    .select('id, bill_number, order_status, payment_status, updated_at')
    .maybeSingle();

  if (updateError) throw updateError;
  if (!updated) {
    throw new ApiError(409, 'Order status changed before it could be marked READY.');
  }

  sendJson(res, 200, {
    order: {
      bill_number: updated.bill_number,
      order_status: updated.order_status,
      payment_status: updated.payment_status,
      updated_at: updated.updated_at
    }
  });
});
