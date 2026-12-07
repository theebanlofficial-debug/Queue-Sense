import { withApi, readJsonBody, requireMethod, sendJson, ApiError } from './_lib/http.js';
import { adminClient } from './_lib/supabase.js';
import { getServerConfig, normalizePhone } from './_lib/env.js';
import { createRazorpayOrder } from './_lib/razorpay.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default withApi(async (req, res) => {
  requireMethod(req, 'POST');

  const config = getServerConfig();
  const body = await readJsonBody(req);
  const paymentMode = String(body.paymentMode || 'cash').trim().toLowerCase();

  if (!['cash', 'online'].includes(paymentMode)) {
    throw new ApiError(400, 'Unsupported payment mode.');
  }
  if (!config.supabaseServiceRoleKey) {
    throw new ApiError(503, 'Order processing is not configured on this deployment.');
  }
  if (paymentMode === 'online' && (!config.razorpayKeyId || !config.razorpayKeySecret)) {
    throw new ApiError(503, 'Online payments are not configured on this deployment.');
  }

  const customerName = String(body.customerName || '')
    .replace(/[\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const customerPhone = normalizePhone(body.customerPhone);

  if (customerName.length < 2 || customerName.length > 80) {
    throw new ApiError(400, 'Please enter your full name (2–80 characters).');
  }
  if (!/^[6-9]\d{9}$/.test(customerPhone)) {
    throw new ApiError(400, 'Please enter a valid 10-digit Indian mobile number.');
  }

  const rawItems = Array.isArray(body.items) ? body.items : [];
  if (!rawItems.length || rawItems.length > 30) {
    throw new ApiError(400, 'Your cart must contain between 1 and 30 dishes.');
  }

  const quantities = new Map();
  for (const item of rawItems) {
    const id = String(item?.menuItemId || '');
    const quantity = Number(item?.quantity);

    if (!UUID_RE.test(id)) throw new ApiError(400, 'Your cart contains an invalid dish.');
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
      throw new ApiError(400, 'Each dish quantity must be between 1 and 20.');
    }

    quantities.set(id, Math.min(20, (quantities.get(id) || 0) + quantity));
  }

  const db = adminClient();

  const { data: menuItems, error: menuError } = await db
    .from('menu_items')
    .select('id, name, price, is_available')
    .in('id', [...quantities.keys()]);

  if (menuError) throw menuError;

  if (!menuItems || menuItems.length !== quantities.size) {
    throw new ApiError(409, 'Some dishes in your cart are no longer on the menu. Please refresh your cart.');
  }

  const soldOut = menuItems.filter((item) => !item.is_available).map((item) => item.name);
  if (soldOut.length) {
    throw new ApiError(409, `${soldOut.join(', ')} ${soldOut.length === 1 ? 'is' : 'are'} sold out. Remove ${soldOut.length === 1 ? 'it' : 'them'} from your cart.`);
  }

  const lines = [];
  let subtotalPaise = 0;

  for (const item of menuItems) {
    const quantity = quantities.get(item.id);
    const unitPaise = Math.round(Number(item.price) * 100);
    const linePaise = unitPaise * quantity;
    subtotalPaise += linePaise;
    lines.push({
      menu_item_id: item.id,
      item_name: item.name,
      price: unitPaise / 100,
      quantity,
      subtotal: linePaise / 100
    });
  }

  const taxPaise = Math.round(subtotalPaise * config.taxRate);
  const totalPaise = subtotalPaise + taxPaise;

  if (totalPaise < 100) {
    throw new ApiError(400, 'The order total is too small for online payment.');
  }

  const { data: order, error: orderError } = await db
    .from('orders')
    .insert({
      customer_name: customerName,
      customer_phone: customerPhone,
      subtotal: subtotalPaise / 100,
      tax: taxPaise / 100,
      total_amount: totalPaise / 100,
      payment_status: 'PENDING',
      order_status: 'PLACED'
    })
    .select('*')
    .single();

  if (orderError) throw orderError;

  const { error: itemsError } = await db
    .from('order_items')
    .insert(lines.map((line) => ({ ...line, order_id: order.id })));

  if (itemsError) {
    await db.from('orders').delete().eq('id', order.id);
    throw itemsError;
  }

  if (paymentMode === 'cash') {
    return sendJson(res, 201, {
      order: {
        id: order.id,
        bill_number: order.bill_number,
        customer_name: order.customer_name,
        customer_phone: order.customer_phone,
        subtotal: Number(order.subtotal),
        tax: Number(order.tax),
        total_amount: Number(order.total_amount),
        payment_status: order.payment_status,
        order_status: order.order_status,
        created_at: order.created_at
      },
      payment: null
    });
  }

  try {
    const razorpayOrder = await createRazorpayOrder({
      amount: totalPaise,
      receipt: order.bill_number,
      notes: {
        bill_number: order.bill_number,
        order_id: order.id,
        customer_phone: customerPhone
      }
    });

    const { data: updated, error: updateError } = await db
      .from('orders')
      .update({ razorpay_order_id: razorpayOrder.id })
      .eq('id', order.id)
      .select('*')
      .single();

    if (updateError) throw updateError;

    return sendJson(res, 201, {
      order: {
        id: updated.id,
        bill_number: updated.bill_number,
        customer_name: updated.customer_name,
        customer_phone: updated.customer_phone,
        subtotal: Number(updated.subtotal),
        tax: Number(updated.tax),
        total_amount: Number(updated.total_amount),
        payment_status: updated.payment_status,
        order_status: updated.order_status,
        created_at: updated.created_at
      },
      payment: {
        key_id: config.razorpayKeyId,
        razorpay_order_id: razorpayOrder.id,
        amount: totalPaise,
        currency: 'INR'
      }
    });
  } catch (error) {
    console.error('[orders] Razorpay order creation failed:', error);
    await db.from('orders').delete().eq('id', order.id);
    throw new ApiError(502, 'Payment could not be started. Please try again in a moment.');
  }
});