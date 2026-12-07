import { requireAdmin } from './admin.js';
import {
  icon,
  money,
  escapeHtml,
  formatDateTime,
  statusPill,
  paymentPill,
  orderStatusLabel,
  toast,
  confirmDialog,
  openModal,
  debounce,
  setButtonLoading
} from '../ui.js';

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const NEXT_STATUS = { PLACED: 'CONFIRMED', CONFIRMED: 'PREPARING', PREPARING: null, READY: 'COMPLETED' };
const NEXT_LABEL = {
  CONFIRMED: 'Confirm order',
  PREPARING: 'Start preparing',
  READY: 'Mark ready',
  COMPLETED: 'Mark completed'
};
const NEXT_SHORT = { CONFIRMED: 'Confirm', PREPARING: 'Prepare', READY: 'Ready', COMPLETED: 'Complete' };
const ACTIVE_STATUSES = ['PLACED', 'CONFIRMED', 'PREPARING', 'READY'];

const alertHost = document.getElementById('ordersAlert');
const tbody = document.getElementById('ordersRows');
const meta = document.getElementById('ordersMeta');
const searchInput = document.getElementById('orderSearch');
const statusSelect = document.getElementById('orderStatusFilter');
const paymentSelect = document.getElementById('orderPaymentFilter');
const rangeSelect = document.getElementById('orderRange');
const refreshBtn = document.getElementById('ordersRefresh');

let supabase = null;
let orders = [];
let isLoading = false;
let queued = false;
let query = '';
let statusFilter = 'all';
let paymentFilter = 'all';
let rangeFilter = 'all';

init();

async function init() {
  const ctx = await requireAdmin();
  if (!ctx) return;
  supabase = ctx.sb;

  searchInput.addEventListener(
    'input',
    debounce(() => {
      query = searchInput.value.trim().toLowerCase();
      render();
    }, 160)
  );
  statusSelect.addEventListener('change', () => {
    statusFilter = statusSelect.value;
    render();
  });
  paymentSelect.addEventListener('change', () => {
    paymentFilter = paymentSelect.value;
    render();
  });
  rangeSelect.addEventListener('change', () => {
    rangeFilter = rangeSelect.value;
    render();
  });

  refreshBtn.addEventListener('click', async () => {
    setButtonLoading(refreshBtn, true, 'Refreshing…');
    await load();
    setButtonLoading(refreshBtn, false);
  });

  tbody.addEventListener('click', onTableClick);

  const schedule = debounce(load, 450);
  supabase
    .channel('admin-orders-live')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, schedule)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'payments' }, schedule)
    .subscribe();

  await load();
}

async function load() {
  if (isLoading) {
    queued = true;
    return;
  }
  isLoading = true;

  try {
    const { data, error } = await supabase
      .from('orders')
      .select(
        '*, order_items(item_name, price, quantity, subtotal), payments(payment_method, transaction_id, payment_status, created_at)'
      )
      .order('created_at', { ascending: false })
      .limit(500);

    if (error) throw error;

    orders = data || [];
    alertHost.innerHTML = '';
    render();
  } catch (error) {
    console.error('[admin-orders]', error);
    alertHost.innerHTML = `
      <div class="alert alert-error" style="margin-bottom:18px">
        ${icon('alert', 18)}
        <div style="flex:1"><strong>Could not load orders.</strong>
          <div style="margin-top:2px">${escapeHtml(error.message || 'Unknown error')}</div></div>
        <button class="btn btn-sm btn-outline" type="button" id="ordersRetry">Retry</button>
      </div>`;
    document.getElementById('ordersRetry')?.addEventListener('click', () => {
      alertHost.innerHTML = '';
      load();
    });
    tbody.innerHTML = `<tr><td colspan="9" class="table-empty">Orders could not be loaded.</td></tr>`;
    meta.textContent = '—';
  } finally {
    isLoading = false;
    if (queued) {
      queued = false;
      load();
    }
  }
}

function render() {
  const todayKey = istKey(new Date());
  const activeCount = orders.filter((order) => ACTIVE_STATUSES.includes(order.order_status)).length;
  const todayCount = orders.filter((order) => istKey(new Date(order.created_at)) === todayKey).length;
  const readyCount = orders.filter((order) => order.order_status === 'READY').length;

  document.getElementById('ordersStatActive').textContent = String(activeCount);
  document.getElementById('ordersStatToday').textContent = String(todayCount);
  document.getElementById('ordersStatReady').textContent = String(readyCount);

  const rows = filteredOrders();
  meta.textContent = `${rows.length} of ${orders.length} orders`;

  if (!rows.length) {
    tbody.innerHTML = `<tr><td colspan="9" class="table-empty">${
      orders.length ? 'No orders match these filters.' : 'No orders yet. New orders appear here in real time.'
    }</td></tr>`;
    return;
  }

  tbody.innerHTML = rows
    .map((order) => {
      const next = NEXT_STATUS[order.order_status];
      const canAdvance = next && (order.payment_status === 'PAID' || !order.razorpay_order_id);
      const advanceTitle = next && !canAdvance ? 'Forward status unlocks once online payment is verified' : '';

      return `
        <tr>
          <td class="cell-bill">${escapeHtml(order.bill_number)}</td>
          <td><div class="cell-strong">${escapeHtml(order.customer_name)}</div></td>
          <td>${escapeHtml(order.customer_phone)}</td>
          <td>${itemCount(order)}</td>
          <td class="cell-strong">${money(order.total_amount)}</td>
          <td>${paymentPill(order.payment_status)}</td>
          <td>${statusPill(order.order_status)}</td>
          <td><div class="cell-sub" style="margin:0">${formatDateTime(order.created_at)}</div></td>
          <td>
            <div class="actions-cell">
              ${canAdvance ? `<button class="btn btn-soft btn-sm" type="button" data-advance="${order.id}" data-next="${next}">${NEXT_SHORT[next]}</button>` : ''}
              <button class="btn btn-ghost btn-icon" type="button" data-view="${order.id}" aria-label="View order ${escapeHtml(order.bill_number)}" ${advanceTitle ? `title="${escapeHtml(advanceTitle)}"` : ''}>${icon('eye', 16)}</button>
            </div>
          </td>
        </tr>`;
    })
    .join('');
}

function filteredOrders() {
  const todayKey = istKey(new Date());
  const cutoff = Date.now() - 7 * 86400000;

  return orders.filter((order) => {
    if (statusFilter !== 'all' && order.order_status !== statusFilter) return false;
    if (paymentFilter !== 'all' && order.payment_status !== paymentFilter) return false;

    const created = new Date(order.created_at);
    if (rangeFilter === 'today' && istKey(created) !== todayKey) return false;
    if (rangeFilter === '7d' && created.getTime() < cutoff) return false;

    if (query) {
      const haystack = `${order.bill_number} ${order.customer_name} ${order.customer_phone}`.toLowerCase();
      if (!haystack.includes(query)) return false;
    }
    return true;
  });
}

function itemCount(order) {
  if (!Array.isArray(order.order_items)) return 0;
  return order.order_items.reduce((sum, item) => sum + Number(item.quantity || 0), 0);
}

async function onTableClick(event) {
  const view = event.target.closest('[data-view]');
  const advance = event.target.closest('[data-advance]');

  if (view) {
    const order = orders.find((entry) => entry.id === view.dataset.view);
    if (order) openOrderModal(order);
    return;
  }

  if (advance) {
    const order = orders.find((entry) => entry.id === advance.dataset.advance);
    if (!order) return;
    advance.disabled = true;
    const ok = await updateStatus(order, advance.dataset.next);
    if (!ok) advance.disabled = false;
  }
}

function openOrderModal(order) {
  const next = NEXT_STATUS[order.order_status];
  const payment = latestPayment(order);
  const items = Array.isArray(order.order_items) ? order.order_items : [];
  const canAdvance = next && (order.payment_status === 'PAID' || !order.razorpay_order_id);
  const canCancel = ACTIVE_STATUSES.includes(order.order_status);

  const warning =
    order.razorpay_order_id && order.payment_status !== 'PAID'
      ? `<div class="alert alert-warning" style="margin-bottom:16px">
          ${icon('alert', 17)}
          <div><strong>Payment not verified.</strong> Kitchen status can only move forward after the Razorpay payment is confirmed by the server.</div>
        </div>`
      : '';

  const body = `
    <div class="pill-row" style="justify-content:flex-start;margin-bottom:16px">
      ${paymentPill(order.payment_status)} ${statusPill(order.order_status)}
    </div>

    <div class="order-detail-grid">
      <div><div class="od-label">Customer</div><div class="od-value">${escapeHtml(order.customer_name)}</div></div>
      <div><div class="od-label">Phone</div><div class="od-value">${escapeHtml(order.customer_phone)}</div></div>
      <div><div class="od-label">Bill number</div><div class="od-value">${escapeHtml(order.bill_number)}</div></div>
      <div><div class="od-label">Placed</div><div class="od-value">${formatDateTime(order.created_at)}</div></div>
    </div>

    ${warning}

    <h4 style="font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:.07em;color:var(--muted-2);margin-bottom:9px">Items</h4>
    <div class="order-detail-items">
      ${
        items.length
          ? items
              .map(
                (item) => `<div class="odi">
                  <span>${Number(item.quantity)} × ${escapeHtml(item.item_name)}</span>
                  <span class="mono">${money(item.subtotal)}</span>
                </div>`
              )
              .join('')
          : '<div class="odi"><span>No line items recorded</span></div>'
      }
    </div>

    <div class="order-detail-total">
      <span>Total paid</span>
      <strong>${money(order.total_amount)}</strong>
    </div>
    <div class="cell-sub" style="margin-top:6px">Subtotal ${money(order.subtotal)} · GST ${money(order.tax)}</div>

    <div class="order-detail-grid" style="margin-top:18px;margin-bottom:0">
      <div><div class="od-label">Payment method</div><div class="od-value">${escapeHtml(paymentMethodLabel(payment))}</div></div>
      <div><div class="od-label">Transaction reference</div><div class="od-value" style="word-break:break-all">${escapeHtml(
        payment?.transaction_id || order.payment_reference || '—'
      )}</div></div>
    </div>`;

  const actions = [];

  if (next && canAdvance) {
    actions.push({
      label: NEXT_LABEL[next],
      variant: 'btn-primary',
      onClick: async () => {
        const ok = await updateStatus(order, next);
        return ok ? undefined : false;
      }
    });
  }

  if (canCancel) {
    actions.push({
      label: 'Cancel order',
      variant: 'btn-danger-soft',
      onClick: async () => {
        const confirmed = await confirmDialog({
          title: `Cancel ${order.bill_number}?`,
          message: 'The customer will see this order as cancelled. This cannot be undone from the dashboard.',
          confirmText: 'Cancel order',
          cancelText: 'Keep order',
          danger: true
        });
        if (!confirmed) return false;
        const ok = await updateStatus(order, 'CANCELLED');
        return ok ? undefined : false;
      }
    });
  }

  actions.push({ label: 'Close', variant: 'btn-outline' });

  openModal({
    title: `Order ${order.bill_number}`,
    size: 'lg',
    body,
    actions
  });
}

async function updateStatus(order, next) {
  const { error } = await supabase.from('orders').update({ order_status: next }).eq('id', order.id);

  if (error) {
    console.error('[admin-orders]', error);
    toast(error.message, 'error', 'Status not updated');
    return false;
  }

  toast(`${order.bill_number} · ${orderStatusLabel(next)}`, 'success');
  await load();
  return true;
}

function latestPayment(order) {
  if (!Array.isArray(order.payments) || !order.payments.length) return null;
  return order.payments
    .slice()
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())[0];
}

function paymentMethodLabel(payment) {
  if (!payment) return '—';
  const method = String(payment.payment_method || '').toLowerCase();
  const labels = { razorpay: 'Razorpay', card: 'Card', upi: 'UPI', netbanking: 'Netbanking', wallet: 'Wallet' };
  return labels[method] || payment.payment_method || '—';
}

function istKey(date) {
  const shifted = new Date(date.getTime() + IST_OFFSET_MS);
  const pad = (n) => String(n).padStart(2, '0');
  return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}`;
}