import { readStorage, writeStorage } from './ui.js';
import { STORAGE_KEYS } from './constants.js';

export function getRememberedOrders() {
  const list = readStorage(STORAGE_KEYS.myOrders, []);
  return Array.isArray(list) ? list : [];
}

/** Remember an order locally so the guest can revisit it without an account. */
export function rememberOrder(order) {
  if (!order?.bill_number || !order?.customer_phone) return;
  const list = getRememberedOrders().filter((entry) => entry.bill_number !== order.bill_number);
  list.unshift({
    bill_number: order.bill_number,
    customer_phone: order.customer_phone,
    customer_name: order.customer_name || '',
    total_amount: Number(order.total_amount) || 0,
    payment_status: order.payment_status || 'PENDING',
    order_status: order.order_status || 'PLACED',
    created_at: order.created_at || new Date().toISOString()
  });
  writeStorage(STORAGE_KEYS.myOrders, list.slice(0, 20));

  writeStorage(STORAGE_KEYS.lastOrder, {
    bill_number: order.bill_number,
    customer_phone: order.customer_phone,
    customer_name: order.customer_name || '',
    total_amount: Number(order.total_amount) || 0
  });
}

export function updateRememberedOrder(billNumber, patch) {
  if (!billNumber) return;
  const list = getRememberedOrders();
  const index = list.findIndex((entry) => entry.bill_number === billNumber);
  if (index === -1) return;
  list[index] = { ...list[index], ...patch };
  writeStorage(STORAGE_KEYS.myOrders, list);
}

export function forgetOrder(billNumber) {
  writeStorage(
    STORAGE_KEYS.myOrders,
    getRememberedOrders().filter((entry) => entry.bill_number !== billNumber)
  );
}

export function getLastOrder() {
  return readStorage(STORAGE_KEYS.lastOrder, null);
}

export function rememberTracking({ bill_number, customer_phone }) {
  if (!bill_number || !customer_phone) return;
  try {
    sessionStorage.setItem(STORAGE_KEYS.track, JSON.stringify({ bill_number, customer_phone }));
  } catch {
    /* session storage may be unavailable */
  }
}

export function getTrackedTarget() {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEYS.track);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}