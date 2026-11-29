import crypto from 'node:crypto';
import { withApi, readJsonBody, requireMethod, sendJson, ApiError } from './_lib/http.js';
import { adminClient } from './_lib/supabase.js';
import { getServerConfig } from './_lib/env.js';
import { fetchPayment, capturePayment } from './_lib/razorpay.js';

export default withApi(async (req, res) => {
  requireMethod(req, 'POST');

  const config = getServerConfig();
  if (!config.razorpayKeySecret || !config.supabaseServiceRoleKey) {
    throw new ApiError(503, 'Payment verification is not configured on this deployment.');
  }

  const body = await readJsonBody(req);
  const razorpayOrderId = String(body.razorpay_order_id || '');
  const razorpayPaymentId = String(body.razorpay_payment_id || '');
  const razorpaySignature = String(body.razorpay_signature || '').toLowerCase();

  if (!razorpayOrderId.startsWith('order_') || !razorpayPaymentId.startsWith('pay_') || !razorpaySignature) {
    throw new ApiError(400, 'Missing or invalid Razorpay payment details.');
  }

  const expectedSignature = crypto
    .createHmac('sha256', config.razorpayKeySecret)
    .update(`${razorpayOrderId}|${razorpayPaymentId}`)
    .digest('hex');

  const provided = Buffer.from(razorpaySignature, 'utf8');
  const expected = Buffer.from(expectedSignature, 'utf8');

  if (provided.length !== expected.length || !crypto.timingSafeEqual(provided, expected)) {
    throw new ApiError(400, 'Payment signature verification failed.');
  }

  const db = adminClient();

  const { data: order, error: orderError } = await db
    .from('orders')
    .select('*')
    .eq('razorpay_order_id', razorpayOrderId)
    .maybeSingle();

  if (orderError) throw orderError;
  if (!order) throw new ApiError(404, 'No order was found for this payment.');

  const respondPaid = (row) =>
    sendJson(res, 200, {
      verified: true,
      order: {
        id: row.id,
        bill_number: row.bill_number,
        subtotal: Number(row.subtotal),
        tax: Number(row.tax),
        total_amount: Number(row.total_amount),
        payment_status: row.payment_status,
        order_status: row.order_status,
        payment_reference: row.payment_reference,
        created_at: row.created_at
      }
    });

  if (order.payment_status === 'PAID') {
    return respondPaid(order);
  }

  let payment = await fetchPayment(razorpayPaymentId);

  if (payment.order_id !== razorpayOrderId) {
    throw new ApiError(400, 'The payment does not belong to this order.');
  }

  const expectedAmount = Math.round(Number(order.total_amount) * 100);
  if (Number(payment.amount) !== expectedAmount) {
    throw new ApiError(400, 'The paid amount does not match the order total.');
  }

  if (payment.currency && payment.currency !== 'INR') {
    throw new ApiError(400, 'The payment currency does not match.');
  }

  if (payment.status === 'authorized') {
    try {
      await capturePayment(razorpayPaymentId, { amount: Number(payment.amount), currency: 'INR' });
    } catch (error) {
      console.error('[verify-payment] capture attempt failed:', error.message);
    }
    payment = await fetchPayment(razorpayPaymentId);
  }

  if (payment.status !== 'captured') {
    throw new ApiError(402, `Payment is ${payment.status}. It has not been captured, so the order stays pending.`);
  }

  const { data: updated, error: updateError } = await db
    .from('orders')
    .update({
      payment_status: 'PAID',
      payment_reference: razorpayPaymentId
    })
    .eq('id', order.id)
    .select('*')
    .single();

  if (updateError) throw updateError;

  const { error: paymentLogError } = await db.from('payments').upsert(
    {
      order_id: order.id,
      payment_method: payment.method || 'razorpay',
      transaction_id: razorpayPaymentId,
      amount: Number(order.total_amount),
      payment_status: 'PAID'
    },
    { onConflict: 'transaction_id' }
  );

  if (paymentLogError) {
    // The money is already captured; keep the order paid and log the bookkeeping issue.
    console.error('[verify-payment] Failed to write payment record:', paymentLogError);
  }

  return respondPaid(updated);
});