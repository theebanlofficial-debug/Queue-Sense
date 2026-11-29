import { mountSite } from './site.js';
import { callApi } from './supabase.js';
import {
  getRememberedOrders,
  forgetOrder,
  rememberTracking,
  updateRememberedOrder
} from './orders-store.js';
import {
  icon,
  money,
  escapeHtml,
  toast,
  confirmDialog,
  formatDateTime,
  statusPill,
  paymentPill
} from './ui.js';

mountSite();

const host = document.getElementById('ordersHost');
const entries = getRememberedOrders();

if (!entries.length) {
  host.innerHTML = `
    <div class="empty-state">
      <div class="empty-icon">${icon('receipt', 28)}</div>
      <h3>No orders yet</h3>
      <p>Once you place an order it will appear here, saved on this device with its live status.</p>
      <a class="btn btn-primary" href="menu.html">${icon('utensils', 16)} Start an order</a>
    </div>`;
} else {
  host.innerHTML = `
    <div class="skeleton" style="height:150px;margin-bottom:16px;border-radius:18px"></div>
    <div class="skeleton" style="height:150px;border-radius:18px"></div>`;
  loadOrders();
}

host.addEventListener('click', async (event) => {
  const open = event.target.closest('[data-open]');
  const forget = event.target.closest('[data-forget]');
  const retry = event.target.closest('[data-retry-orders]');

  if (open) {
    const entry = getRememberedOrders().find((item) => item.bill_number === open.dataset.open);
    if (entry) {
      rememberTracking({ bill_number: entry.bill_number, customer_phone: entry.customer_phone });
      window.location.href = 'track.html';
    }
    return;
  }

  if (forget) {
    const bill = forget.dataset.forget;
    const confirmed = await confirmDialog({
      title: 'Remove this order?',
      message: `Bill ${bill} will be removed from this device. The kitchen record is not affected.`,
      confirmText: 'Remove',
      danger: true
    });
    if (!confirmed) return;
    forgetOrder(bill);
    forget.closest('.my-order-card')?.remove();
    toast('Order removed from this device', 'info');
    if (!getRememberedOrders().length) {
      host.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">${icon('receipt', 28)}</div>
          <h3>No orders yet</h3>
          <p>Browse the menu to place your first order.</p>
          <a class="btn btn-primary" href="menu.html">Browse the menu</a>
        </div>`;
    }
    return;
  }

  if (retry) {
    loadOrders();
  }
});

async function loadOrders() {
  const list = getRememberedOrders();
  if (!list.length) return;

  host.innerHTML = `
    <div class="skeleton" style="height:150px;margin-bottom:16px;border-radius:18px"></div>
    <div class="skeleton" style="height:150px;border-radius:18px"></div>`;

  const results = await Promise.allSettled(
    list.map((entry) =>
      callApi(`/api/order?bill=${encodeURIComponent(entry.bill_number)}&phone=${encodeURIComponent(entry.customer_phone)}`)
    )
  );

  let staleCount = 0;

  const cards = results.map((result, index) => {
    const cached = list[index];

    if (result.status === 'fulfilled') {
      const order = result.value.order;
      updateRememberedOrder(order.bill_number, {
        payment_status: order.payment_status,
        order_status: order.order_status,
        total_amount: order.total_amount
      });
      return cardHTML(order, false);
    }

    staleCount += 1;
    return cardHTML(
      {
        bill_number: cached.bill_number,
        customer_name: cached.customer_name || 'Guest',
        total_amount: cached.total_amount,
        payment_status: cached.payment_status,
        order_status: cached.order_status,
        created_at: cached.created_at,
        items: null
      },
      true
    );
  });

  host.innerHTML = `
    ${staleCount ? `<div class="alert alert-warning" style="margin-bottom:18px">
      ${icon('alert', 18)}
      <div style="flex:1"><strong>${staleCount} ${staleCount === 1 ? 'order' : 'orders'} could not be refreshed.</strong> Showing the last known status. Start the app with the API running for live updates.</div>
      <button class="btn btn-sm btn-outline" type="button" data-retry-orders>Retry</button>
    </div>` : ''}
    <div class="my-orders-grid">
      ${cards.join('')}
    </div>
    <p class="text-xs text-muted" style="margin-top:18px">Orders are stored in this browser only. Clearing site data will remove them — note your bill number if you need it later.</p>`;
}

function cardHTML(order, stale) {
  const itemCount = Array.isArray(order.items) ? order.items.length : null;

  return `
    <article class="panel my-order-card">
      <div class="my-order-head">
        <div>
          <span class="cell-bill">${escapeHtml(order.bill_number)}</span>
          <div class="cell-sub">${formatDateTime(order.created_at)}</div>
        </div>
        <div class="pill-row">
          ${paymentPill(order.payment_status)}
          ${statusPill(order.order_status)}
        </div>
      </div>
      <div class="my-order-body">
        <div><span class="my-order-label">Customer</span><strong>${escapeHtml(order.customer_name)}</strong></div>
        <div><span class="my-order-label">Total</span><strong class="mono">${money(order.total_amount)}</strong></div>
        <div><span class="my-order-label">Items</span><strong>${itemCount === null ? '—' : itemCount}</strong></div>
      </div>
      ${stale ? `<div class="alert alert-warning" style="margin:0 18px;font-size:12px">${icon('info', 15)} Live status unavailable.</div>` : ''}
      <div class="my-order-actions">
        <button class="btn btn-primary btn-sm" type="button" data-open="${escapeHtml(order.bill_number)}">View details ${icon('arrowRight', 14)}</button>
        <button class="btn btn-ghost btn-sm" type="button" data-forget="${escapeHtml(order.bill_number)}">${icon('trash', 14)} Remove</button>
      </div>
    </article>`;
}