import { mountSite } from './site.js';
import { callApi } from './supabase.js';
import { getTrackedTarget, getLastOrder, getRememberedOrders, rememberTracking, updateRememberedOrder } from './orders-store.js';
import { ORDER_STEPS } from './constants.js';
import {
  icon,
  money,
  escapeHtml,
  toast,
  setButtonLoading,
  formatDateTime,
  formatTime,
  statusPill,
  paymentPill,
  orderStatusLabel,
  isValidPhone,
  normalizePhone,
  debounce
} from './ui.js';

mountSite();

const form = document.getElementById('trackForm');
const billInput = document.getElementById('trackBill');
const phoneInput = document.getElementById('trackPhone');
const billError = document.getElementById('billError');
const phoneError = document.getElementById('phoneError');
const submitBtn = document.getElementById('trackSubmit');
const resultHost = document.getElementById('trackResult');

let pollTimer = null;
let currentBill = '';
let currentPhone = '';

form.addEventListener('submit', (event) => {
  event.preventDefault();
  lookup({ showSpinner: true });
});

billInput.addEventListener('input', () => {
  billInput.value = billInput.value.toUpperCase().replace(/\s/g, '');
  billInput.classList.remove('invalid');
  billError.textContent = '';
});

phoneInput.addEventListener('input', () => {
  phoneInput.value = phoneInput.value.replace(/\D/g, '').slice(0, 10);
  phoneInput.classList.remove('invalid');
  phoneError.textContent = '';
});

resultHost.addEventListener('click', (event) => {
  const refresh = event.target.closest('#refreshTrack');
  if (refresh) lookup({ showSpinner: false, silentButton: true });
});

prefillFromStorage();

function prefillFromStorage() {
  const params = new URLSearchParams(window.location.search);
  const target = {
    bill_number: params.get('bill') || '',
    customer_phone: params.get('phone') || ''
  };

  const stored = getTrackedTarget();
  const last = getLastOrder();
  const remembered = getRememberedOrders()[0];

  billInput.value = target.bill_number || stored?.bill_number || last?.bill_number || remembered?.bill_number || '';
  phoneInput.value =
    normalizePhone(target.customer_phone) ||
    stored?.customer_phone ||
    last?.customer_phone ||
    remembered?.customer_phone ||
    '';

  if (billInput.value && phoneInput.value) {
    lookup({ showSpinner: false });
  }
}

function validate() {
  let ok = true;
  const bill = billInput.value.trim().toUpperCase();
  const phone = normalizePhone(phoneInput.value);

  if (!/^QS-\d{8}-\d{4,}$/.test(bill)) {
    billInput.classList.add('invalid');
    billError.textContent = 'Enter a bill number like QS-20261129-0001.';
    ok = false;
  }

  if (!isValidPhone(phone)) {
    phoneInput.classList.add('invalid');
    phoneError.textContent = 'Enter the 10-digit mobile number used at checkout.';
    ok = false;
  }

  if (!ok) {
    (billError.textContent ? billInput : phoneInput).focus();
  }

  return { ok, bill, phone };
}

async function lookup({ showSpinner = true, silentButton = false } = {}) {
  const { ok, bill, phone } = validate();
  if (!ok) return;

  currentBill = bill;
  currentPhone = phone;

  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }

  if (showSpinner) setButtonLoading(submitBtn, true, 'Finding order…');
  if (silentButton) {
    const btn = document.getElementById('refreshTrack');
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = `<span class="spinner" style="border-color:rgba(37,99,255,.25);border-top-color:var(--primary)"></span> Refreshing`;
    }
  }

  try {
    const data = await callApi(`/api/order?bill=${encodeURIComponent(bill)}&phone=${encodeURIComponent(phone)}`);
    const order = data.order;

    rememberTracking({ bill_number: bill, customer_phone: phone });
    updateRememberedOrder(bill, {
      payment_status: order.payment_status,
      order_status: order.order_status,
      total_amount: order.total_amount
    });

    renderOrder(order);
    schedulePolling(order);
  } catch (error) {
    renderError(error);
  } finally {
    setButtonLoading(submitBtn, false);
  }
}

function schedulePolling(order) {
  if (pollTimer) clearInterval(pollTimer);
  if (!['PLACED', 'CONFIRMED', 'PREPARING', 'READY'].includes(order.order_status)) return;

  pollTimer = setInterval(async () => {
    if (document.hidden) return;
    try {
      const data = await callApi(
        `/api/order?bill=${encodeURIComponent(currentBill)}&phone=${encodeURIComponent(currentPhone)}`
      );
      const latest = data.order;
      renderOrder(latest);
      schedulePolling(latest);
    } catch {
      const stamp = document.getElementById('lastChecked');
      if (stamp) stamp.textContent = 'Live refresh paused — reconnect to update';
    }
  }, 12000);
}

function renderOrder(order) {
  const cancelled = order.order_status === 'CANCELLED';
  const ready = order.order_status === 'READY';
  const completed = order.order_status === 'COMPLETED';
  const currentIndex = ORDER_STEPS.findIndex((step) => step.key === order.order_status);

  const timeline = cancelled
    ? `<div class="alert alert-error" style="margin-top:8px">
        ${icon('alert', 18)}
        <div><strong>This order was cancelled.</strong> Please speak to the counter if you need help with a payment.</div>
      </div>`
    : `<div class="timeline" style="margin-top:34px">
        ${ORDER_STEPS.map(
          (step, index) => `
          <div class="track-step ${index <= currentIndex ? 'done' : ''} ${index === currentIndex ? 'current' : ''}">
            <span class="track-dot">${index <= currentIndex ? icon('check', 15) : icon('clock', 14)}</span>
            <span class="track-label">${step.label}<small>${step.hint}</small></span>
          </div>`
        ).join('')}
      </div>`;

  const statusAlert = ready
    ? `<div class="alert alert-success" style="margin-top:24px">
        ${icon('checkCircle', 18)}
        <div><strong>Your order is ready!</strong> Show bill <strong>${escapeHtml(order.bill_number)}</strong> at the pickup counter.</div>
      </div>`
    : completed
      ? `<div class="alert alert-info" style="margin-top:24px">
          ${icon('checkCircle', 18)}
          <div><strong>Order completed.</strong> Thank you for ordering with QueueSense. We hope you enjoyed your meal!</div>
        </div>`
      : '';

  const isCashOrder = !order.razorpay_order_id;

  const paymentAlert =
    order.payment_status !== 'PAID' && !cancelled
      ? isCashOrder
        ? `<div class="alert alert-info" style="margin-top:16px">
            ${icon('info', 18)}
            <div><strong>Payment is due at the counter.</strong> Show bill ${escapeHtml(order.bill_number)} when collecting your order.</div>
          </div>`
        : `<div class="alert alert-warning" style="margin-top:16px">
            ${icon('alert', 18)}
            <div><strong>Payment not verified yet.</strong> Do not pay again. Show this bill at the counter if you completed a payment.</div>
          </div>`
      : '';

  resultHost.innerHTML = `
    <div class="track-hero">
      <div class="track-hero-top">
        <div>
          <span class="track-bill">Bill number</span>
          <div class="track-bill-number">${escapeHtml(order.bill_number)}</div>
        </div>
        <span class="track-status ${cancelled ? 'cancelled' : ''}">
          <span class="dot"></span>${escapeHtml(orderStatusLabel(order.order_status))}
        </span>
      </div>
      <div class="track-meta">
        <div>Customer<strong>${escapeHtml(order.customer_name)}</strong></div>
        <div>Ordered at<strong>${formatDateTime(order.created_at)}</strong></div>
        <div>Amount<strong>${money(order.total_amount)}</strong></div>
      </div>
    </div>

    <div class="panel" style="margin-top:18px">
      <div class="panel-body">
        ${statusAlert}
        ${timeline}
        ${paymentAlert}
        <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin-top:22px;flex-wrap:wrap">
          <span class="live-indicator"><span class="dot"></span><span id="lastChecked">Live · checked ${formatTime(new Date())}</span></span>
          <button class="btn btn-outline btn-sm" type="button" id="refreshTrack">${icon('refresh', 14)} Refresh status</button>
        </div>
      </div>
    </div>

    <div class="detail-grid">
      <div class="panel">
        <div class="panel-head"><h3>Ordered items</h3></div>
        <div class="panel-body">
          ${order.items
            .map(
              (item) => `
            <div class="order-line">
              <span>${item.quantity} × ${escapeHtml(item.item_name)}</span>
              <strong class="mono">${money(item.subtotal)}</strong>
            </div>`
            )
            .join('')}
          <div class="sum-row" style="margin-top:12px"><span>Subtotal</span><span>${money(order.subtotal)}</span></div>
          <div class="sum-row"><span>GST</span><span>${money(order.tax)}</span></div>
          <div class="sum-total"><span>Total</span><strong>${money(order.total_amount)}</strong></div>
        </div>
      </div>

      <div class="panel">
        <div class="panel-head"><h3>Payment</h3></div>
        <div class="panel-body">
          <div class="detail-list">
            <div class="detail-row"><span>Payment status</span><span>${paymentPill(order.payment_status)}</span></div>
            <div class="detail-row"><span>Order status</span><span>${statusPill(order.order_status)}</span></div>
            <div class="detail-row"><span>Method</span><strong>${order.razorpay_order_id ? 'Razorpay' : 'Cash at counter'}</strong></div>
            <div class="detail-row"><span>Transaction ID</span><strong class="mono" style="font-size:11px;max-width:170px;overflow-wrap:anywhere">${escapeHtml(order.razorpay_order_id ? order.payment_reference || 'Awaiting verification' : 'Not applicable')}</strong></div>
            <div class="detail-row"><span>Placed</span><strong>${formatDateTime(order.created_at)}</strong></div>
          </div>
          <div class="summary-note" style="margin-top:16px">
            ${icon('info', 16)}
            <span>Keep this page open for live updates, or use My Orders to find this bill later on this device.</span>
          </div>
        </div>
      </div>
    </div>`;
}

function renderError(error) {
  resultHost.innerHTML = `
    <div class="panel">
      <div class="panel-body">
        <div class="alert alert-error">
          ${icon('alert', 18)}
          <div>
            <strong>We couldn't find that order.</strong>
            <div style="margin-top:2px">${escapeHtml(error.message || 'Check the bill number and mobile number and try again.')}</div>
          </div>
        </div>
        <div style="margin-top:16px;display:flex;gap:10px;flex-wrap:wrap">
          <a class="btn btn-outline btn-sm" href="my-orders.html">${icon('receipt', 14)} My orders</a>
          <a class="btn btn-ghost btn-sm" href="menu.html">Back to menu</a>
        </div>
      </div>
    </div>`;
}