import { mountSite } from './site.js';
import { callApi } from './supabase.js';
import { getRememberedOrders, updateRememberedOrder, rememberTracking, getLastOrder } from './orders-store.js';
import { icon, money, escapeHtml, formatDateTime, statusPill, paymentPill } from './ui.js';

mountSite();

const host = document.getElementById('resultHost');
const params = new URLSearchParams(window.location.search);
const billFromUrl = params.get('bill');
const lastOrder = getLastOrder();
const remembered = getRememberedOrders();
const fallbackOrder = lastOrder ? remembered.find((entry) => entry.bill_number === lastOrder.bill_number) : remembered[0];

const billNumber = billFromUrl || lastOrder?.bill_number || '';
const phone = fallbackOrder?.customer_phone || lastOrder?.customer_phone || '';

if (!billNumber || !phone) {
  renderLookup();
} else {
  loadOrder();
}

function showLoading(message = 'Loading your order') {
  host.innerHTML = `
    <div class="result-card">
      <div class="loader-ring"></div>
      <h1 style="font-size:21px">${escapeHtml(message)}</h1>
      <p>Fetching your order details from our server…</p>
    </div>`;
}

async function loadOrder() {
  showLoading('Loading your order');
  try {
    const data = await callApi(`/api/order?bill=${encodeURIComponent(billNumber)}&phone=${encodeURIComponent(phone)}`);
    const order = data.order;

    updateRememberedOrder(order.bill_number, {
      payment_status: order.payment_status,
      order_status: order.order_status
    });
    rememberTracking({ bill_number: order.bill_number, customer_phone: phone });

    renderResult(order);
  } catch (error) {
    renderError(error);
  }
}

function renderResult(order) {
  const paid = order.payment_status === 'PAID';
  const cancelled = order.order_status === 'CANCELLED';
  const pending = !paid && !cancelled;
  const isCashOrder = !order.razorpay_order_id;

  const iconClass = paid ? '' : pending ? 'pending' : 'error';
  const iconName = paid ? 'checkCircle' : pending ? 'receipt' : 'clock';
  const title = paid ? 'Payment confirmed' : cancelled ? 'Order cancelled' : 'Order placed';
  const subtitle = paid
    ? `Thank you, ${escapeHtml(order.customer_name.split(' ')[0])}. Your order is in the kitchen queue.`
    : cancelled
      ? 'This order was cancelled by the counter.'
      : `Thank you, ${escapeHtml(order.customer_name.split(' ')[0])}. Show bill ${escapeHtml(order.bill_number)} at the counter to collect your order.`;

  host.innerHTML = `
    <div class="result-card">
      <div class="result-icon ${iconClass}">${icon(iconName, 36)}</div>
      <h1>${title}</h1>
      <p>${subtitle}</p>

      <div class="result-bill">
        <div>
          <span>Bill number</span>
          <strong>${escapeHtml(order.bill_number)}</strong>
        </div>
        <div style="text-align:right">
          <span>Total amount</span>
          <strong>${money(order.total_amount)}</strong>
        </div>
      </div>

      <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap">
        ${paymentPill(order.payment_status)}
        ${statusPill(order.order_status)}
      </div>

      ${paid
        ? `<div class="alert alert-success" style="margin-top:18px;text-align:left">
            ${icon('checkCircle', 18)}
            <div><strong>Payment verified on the server.</strong> Show bill ${escapeHtml(order.bill_number)} at the pickup counter when your order is ready.</div>
          </div>`
        : cancelled
          ? `<div class="alert alert-error" style="margin-top:18px;text-align:left">
              ${icon('alert', 18)}
              <div><strong>Order cancelled.</strong> Please speak to the counter if you need help.</div>
            </div>`
          : isCashOrder
            ? `<div class="alert alert-info" style="margin-top:18px;text-align:left">
                ${icon('info', 18)}
                <div><strong>Payment is due at the counter.</strong> Show bill ${escapeHtml(order.bill_number)} when collecting your order.</div>
              </div>`
            : `<div class="alert alert-warning" style="margin-top:18px;text-align:left">
                ${icon('alert', 18)}
                <div><strong>Do not pay again.</strong> If money was deducted, show bill ${escapeHtml(order.bill_number)} at the counter and the staff will verify it with the payment reference.</div>
              </div>`}

      <div class="result-details">
        <div style="display:flex;justify-content:space-between;gap:12px;align-items:center;margin-bottom:12px">
          <strong style="font-size:13px;color:var(--ink)">Order details</strong>
          <span class="text-xs text-muted">${formatDateTime(order.created_at)}</span>
        </div>
        ${order.items
          .map(
            (item) => `
          <div class="order-line">
            <span>${item.quantity} × ${escapeHtml(item.item_name)}</span>
            <strong class="mono">${money(item.subtotal)}</strong>
          </div>`
          )
          .join('')}
        <div class="sum-row" style="margin-top:10px"><span>Subtotal</span><span>${money(order.subtotal)}</span></div>
        <div class="sum-row"><span>GST</span><span>${money(order.tax)}</span></div>
        <div class="sum-total"><span>${paid ? 'Total paid' : 'Total payable'}</span><strong>${money(order.total_amount)}</strong></div>
        ${order.payment_reference
          ? `<div class="detail-row" style="margin-top:12px"><span>Payment reference</span><strong class="mono" style="font-size:11.5px">${escapeHtml(order.payment_reference)}</strong></div>`
          : ''}
      </div>

      <div class="result-actions">
        <a class="btn btn-primary btn-lg btn-block" href="track.html">${icon('receipt', 17)} Track your order</a>
        <a class="btn btn-outline btn-block" href="menu.html">${icon('utensils', 16)} Back to menu</a>
      </div>
    </div>`;
}

function renderError(error) {
  host.innerHTML = `
    <div class="result-card">
      <div class="result-icon error">${icon('alert', 36)}</div>
      <h1>We couldn't load this order</h1>
      <p>${escapeHtml(error.message || 'The order lookup failed.')}</p>
      <div class="alert alert-error" style="margin-top:18px;text-align:left">
        ${icon('info', 18)}
        <div>If you completed a payment, open the tracking page with your bill number and mobile number to check its status.</div>
      </div>
      <div class="result-actions">
        <a class="btn btn-primary btn-block" href="track.html">${icon('receipt', 16)} Track an order</a>
        <button class="btn btn-outline btn-block" type="button" onclick="window.location.reload()">${icon('refresh', 15)} Try again</button>
      </div>
    </div>`;
}

function renderLookup() {
  host.innerHTML = `
    <div class="result-card">
      <div class="result-icon pending">${icon('receipt', 34)}</div>
      <h1>No recent order found</h1>
      <p>We could not find an order on this device. Look up your order with the bill number and mobile number used at checkout.</p>
      <div class="result-actions">
        <a class="btn btn-primary btn-lg btn-block" href="track.html">${icon('search', 16)} Look up my order</a>
        <a class="btn btn-outline btn-block" href="menu.html">Back to menu</a>
      </div>
    </div>`;
}