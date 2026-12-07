import { withApi, requireMethod, sendJson, ApiError } from './_lib/http.js';
import { adminClient } from './_lib/supabase.js';
import { normalizePhone } from './_lib/env.js';

export default withApi(async (req, res) => {
  requireMethod(req, 'GET');

  const billNumber = String(req.query?.bill || '').trim().toUpperCase();
  const phone = normalizePhone(req.query?.phone || '');

  if (!/^QS-\d{8}-\d{4,}$/.test(billNumber)) {
    throw new ApiError(400, 'Enter a valid bill number (for example QS-20261129-0001).');
  }
  if (!/^[6-9]\d{9}$/.test(phone)) {
    throw new ApiError(400, 'Enter the 10-digit mobile number used at checkout.');
  }

  const db = adminClient();

  const { data: order, error } = await db
    .from('orders')
    .select('*')
    .eq('bill_number', billNumber)
    .eq('customer_phone', phone)
    .maybeSingle();

  if (error) throw error;
  if (!order) {
    throw new ApiError(404, 'No order matches that bill number and mobile number.');
  }

  const { data: items, error: itemsError } = await db
    .from('order_items')
    .select('item_name, price, quantity, subtotal')
    .eq('order_id', order.id)
    .order('item_name', { ascending: true });

  if (itemsError) throw itemsError;

  const { data: paymentRows, error: paymentError } = await db
    .from('payments')
    .select('payment_method, transaction_id, amount, payment_status, created_at')
    .eq('order_id', order.id)
    .order('created_at', { ascending: false })
    .limit(1);

  if (paymentError) throw paymentError;

  sendJson(res, 200, {
    order: {
      id: order.id,
      bill_number: order.bill_number,
      customer_name: order.customer_name,
      subtotal: Number(order.subtotal),
      tax: Number(order.tax),
      total_amount: Number(order.total_amount),
      payment_status: order.payment_status,
      order_status: order.order_status,
      payment_reference: order.payment_reference,
      razorpay_order_id: order.razorpay_order_id,
      created_at: order.created_at,
      updated_at: order.updated_at,
      items: (items || []).map((item) => ({
        item_name: item.item_name,
        price: Number(item.price),
        quantity: item.quantity,
        subtotal: Number(item.subtotal)
      })),
      payment: paymentRows?.[0] || null
    }
  });
});