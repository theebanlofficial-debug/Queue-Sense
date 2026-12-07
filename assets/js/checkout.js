import { mountSite } from './site.js';
import { getSupabase, fetchPublicConfig, callApi, SetupError } from './supabase.js';
import { getCart, reconcileCart, clearCart, cartTotals } from './cart.js';
import { rememberOrder, rememberTracking, getLastOrder } from './orders-store.js';
import {
  icon,
  money,
  escapeHtml,
  toast,
  setButtonLoading,
  isValidPhone,
  normalizePhone
} from './ui.js';

mountSite();

const content = document.getElementById('checkoutContent');
const form = document.getElementById('checkoutForm');
const summary = document.getElementById('checkoutSummary');
const alertHost = document.getElementById('checkoutAlert');
const orderButton = document.getElementById('orderButton');
const nameInput = document.getElementById('customerName');
const phoneInput = document.getElementById('customerPhone');
const nameError = document.getElementById('nameError');
const phoneError = document.getElementById('phoneError');

let items = getCart();
let taxRate = 0.05;
let config = null;
let blockedMessage = '';
let submitting = false;

if (!items.length) {
  renderEmptyCart();
} else {
  renderSummary();
  prefill();
  form?.addEventListener('submit', onSubmit);
  phoneInput?.addEventListener('input', () => {
    phoneInput.value = phoneInput.value.replace(/\D/g, '').slice(0, 10);
    clearFieldError(phoneInput, phoneError);
  });
  nameInput?.addEventListener('input', () => clearFieldError(nameInput, nameError));
  init();
}

async function init() {
  try {
    config = await fetchPublicConfig();
    if (Number.isFinite(Number(config.taxRate))) taxRate = Number(config.taxRate);

    const supabase = await getSupabase();
    const result = await reconcileCart(supabase);
    items = result.items;

    if (!items.length) {
      renderEmptyCart();
      return;
    }

    if (result.unavailable.length) {
      blockedMessage = `${result.unavailable.join(', ')} ${result.unavailable.length === 1 ? 'is' : 'are'} sold out. Update your cart to continue.`;
      showAlert(
        'warning',
        'Some items are sold out',
        blockedMessage,
        `<a class="btn btn-sm btn-outline" href="cart.html">Update cart</a>`
      );
    }

    renderSummary();
    updateOrderButton();
  } catch (error) {
    blockedMessage = error instanceof SetupError ? error.message : `Live prices could not be verified. ${error.message || ''}`;
    renderSummary();
    showAlert(
      'error',
      'Checkout is temporarily unavailable',
      `${blockedMessage} Start the app with "npm run dev" and confirm your Supabase configuration.`
    );
    updateOrderButton();
  }
}

function renderEmptyCart() {
  if (!content) return;
  content.innerHTML = `
    <div class="empty-state">
      <div class="empty-icon">${icon('cart', 28)}</div>
      <h3>Your cart is empty</h3>
      <p>Add something delicious from the menu before checking out.</p>
      <a class="btn btn-primary" href="menu.html">${icon('utensils', 16)} Browse the menu</a>
    </div>`;
}

function renderSummary() {
  if (!summary) return;
  if (!items.length) {
    summary.innerHTML = '<div class="text-muted text-sm">Your cart is empty.</div>';
    return;
  }

  const totals = cartTotals(items, taxRate);

  summary.innerHTML = `
    <div style="margin-bottom:14px">
      ${items
        .map(
          (item) => `
        <div class="order-line">
          <span>${item.quantity} × ${escapeHtml(item.name)}${item.is_available === false ? '<span class="pill pill-cancelled" style="margin-left:6px">Sold out</span>' : ''}</span>
          <strong class="mono">${money(Number(item.price) * item.quantity)}</strong>
        </div>`
        )
        .join('')}
    </div>
    <div class="sum-row"><span>Subtotal</span><span>${money(totals.subtotal)}</span></div>
    <div class="sum-row"><span>GST (${Math.round(taxRate * 100)}%)</span><span>${money(totals.tax)}</span></div>
    <div class="sum-row"><span>Pickup at counter</span><span style="color:var(--success)">Free</span></div>
    <div class="sum-total"><span>Total payable</span><strong>${money(totals.total)}</strong></div>
    <div class="summary-note">
      ${icon('receipt', 16)}
      <span>Your bill number appears immediately after the order is saved. Show it at the counter for pickup.</span>
    </div>`;
}

function updateOrderButton() {
  if (!orderButton) return;
  orderButton.disabled = submitting || Boolean(blockedMessage);
}

function showAlert(type, title, message, extra = '') {
  if (!alertHost) return;
  alertHost.innerHTML = `
    <div class="alert alert-${type}">
      ${icon(type === 'error' ? 'alert' : type === 'warning' ? 'alert' : 'info', 18)}
      <div style="flex:1">
        <strong>${escapeHtml(title)}</strong>
        <div style="margin-top:2px">${escapeHtml(message)}</div>
        ${extra ? `<div style="margin-top:10px">${extra}</div>` : ''}
      </div>
    </div>`;
}

function prefill() {
  const last = getLastOrder();
  if (!last) return;
  if (!nameInput.value && last.customer_name) nameInput.value = last.customer_name;
  if (!phoneInput.value && last.customer_phone) phoneInput.value = last.customer_phone;
}

function setFieldError(input, errorEl, message) {
  input.classList.add('invalid');
  input.setAttribute('aria-invalid', 'true');
  if (errorEl) errorEl.textContent = message;
}

function clearFieldError(input, errorEl) {
  input.classList.remove('invalid');
  input.removeAttribute('aria-invalid');
  if (errorEl) errorEl.textContent = '';
}

function validate() {
  let ok = true;
  const name = nameInput.value.trim();
  if (name.length < 2) {
    setFieldError(nameInput, nameError, 'Enter the name for your order (at least 2 characters).');
    ok = false;
  } else if (name.length > 80) {
    setFieldError(nameInput, nameError, 'Name must be 80 characters or fewer.');
    ok = false;
  } else {
    clearFieldError(nameInput, nameError);
  }

  if (!isValidPhone(phoneInput.value)) {
    setFieldError(phoneInput, phoneError, 'Enter a valid 10-digit Indian mobile number starting with 6–9.');
    ok = false;
  } else {
    clearFieldError(phoneInput, phoneError);
  }

  if (!ok) {
    (nameInput.classList.contains('invalid') ? nameInput : phoneInput).focus();
  }

  return { ok, name, phone: normalizePhone(phoneInput.value) };
}

async function onSubmit(event) {
  event.preventDefault();
  if (submitting || blockedMessage) return;

  const { ok, name, phone } = validate();
  if (!ok) return;

  submitting = true;
  setButtonLoading(orderButton, true, 'Creating order…');

  try {
    const response = await callApi('/api/orders', {
      method: 'POST',
      body: {
        customerName: name,
        customerPhone: phone,
        items: items.map((item) => ({ menuItemId: item.id, quantity: item.quantity })),
        paymentMode: 'cash'
      }
    });

    const order = response.order;
    rememberOrder({ ...order, customer_phone: phone });
    rememberTracking({ bill_number: order.bill_number, customer_phone: phone });
    clearCart();

    window.location.replace(`payment-result.html?bill=${encodeURIComponent(order.bill_number)}`);
  } catch (error) {
    submitting = false;
    setButtonLoading(orderButton, false);
    updateOrderButton();
    showAlert(
      'error',
      'We could not place your order',
      error.message || 'Please try again.',
      error.status === 409 ? '<a class="btn btn-sm btn-outline" href="cart.html">Update cart</a>' : ''
    );
    toast(error.message || 'Could not create the order', 'error');
  }
}
