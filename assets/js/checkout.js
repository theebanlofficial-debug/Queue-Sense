import { mountSite } from './site.js';
import { getSupabase, fetchPublicConfig, callApi, SetupError } from './supabase.js';
import { getCart, reconcileCart, clearCart, cartTotals } from './cart.js';
import { rememberOrder, updateRememberedOrder, rememberTracking, getLastOrder } from './orders-store.js';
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
const paymentsNotice = document.getElementById('paymentsNotice');
const payButton = document.getElementById('payButton');
const nameInput = document.getElementById('customerName');
const phoneInput = document.getElementById('customerPhone');
const nameError = document.getElementById('nameError');
const phoneError = document.getElementById('phoneError');
const overlay = document.getElementById('paymentOverlay');
const overlayTitle = document.getElementById('overlayTitle');
const overlayText = document.getElementById('overlayText');

let items = getCart();
let taxRate = 0.05;
let config = null;
let paymentsReady = false;
let blockedMessage = '';
let submitting = false;
let currentOrder = null;
let currentCustomer = { name: '', phone: '' };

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
    updatePayButton();

    paymentsReady = Boolean(config.paymentsEnabled && config.razorpayKeyId);
    if (!paymentsReady) {
      paymentsNotice.innerHTML = `
        <div class="alert alert-warning">
          ${icon('alert', 18)}
          <div><strong>Online payment is not configured.</strong> Add your Razorpay test keys to <code>.env.local</code>, restart the dev server, then reload this page.</div>
        </div>`;
      updatePayButton();
      return;
    }

    const loaded = await loadRazorpayScript();
    if (!loaded) {
      paymentsReady = false;
      showAlert(
        'error',
        'Payment window could not load',
        'The Razorpay checkout script was blocked or is offline. Check your internet connection and reload the page.'
      );
    }
    updatePayButton();
  } catch (error) {
    blockedMessage = error instanceof SetupError ? error.message : `Live prices could not be verified. ${error.message || ''}`;
    renderSummary();
    showAlert(
      'error',
      'Checkout is temporarily unavailable',
      `${blockedMessage} Start the app with "npx vercel dev" and confirm your Supabase and Razorpay configuration.`
    );
    updatePayButton();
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
      ${icon('timer', 16)}
      <span>Orders are prepared after payment verification. Show your bill number at the counter for pickup.</span>
    </div>`;

  updatePayButtonLabel(totals.total);
}

function updatePayButtonLabel(total) {
  if (!payButton) return;
  const totals = cartTotals(items, taxRate);
  const value = Number.isFinite(total) ? total : totals.total;
  payButton.innerHTML = `${icon('lock', 16)} Pay ${money(value)} securely`;
}

function updatePayButton() {
  if (!payButton) return;
  const totals = cartTotals(items, taxRate);
  updatePayButtonLabel(totals.total);
  payButton.disabled = submitting || Boolean(blockedMessage) || !paymentsReady;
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
  if (submitting || blockedMessage || !paymentsReady) return;

  const { ok, name, phone } = validate();
  if (!ok) return;

  currentCustomer = { name, phone };
  submitting = true;
  setButtonLoading(payButton, true, 'Creating order…');

  try {
    const response = await callApi('/api/orders', {
      method: 'POST',
      body: {
        customerName: name,
        customerPhone: phone,
        items: items.map((item) => ({ menuItemId: item.id, quantity: item.quantity }))
      }
    });

    const order = response.order;
    currentOrder = order;

    rememberOrder({ ...order, customer_phone: phone });
    rememberTracking({ bill_number: order.bill_number, customer_phone: phone });

    openRazorpay(order, response.payment);
  } catch (error) {
    submitting = false;
    setButtonLoading(payButton, false);
    updatePayButton();
    showAlert(
      'error',
      'We could not start your order',
      error.message || 'Please try again.',
      error.status === 409 ? '<a class="btn btn-sm btn-outline" href="cart.html">Update cart</a>' : ''
    );
    toast(error.message || 'Could not create the order', 'error');
  }
}

function openRazorpay(order, payment) {
  if (!window.Razorpay) {
    handlePaymentIssue(order, 'The Razorpay checkout window is unavailable. Reload the page and try again.', 'error');
    return;
  }

  try {
    const checkout = new window.Razorpay({
      key: payment.key_id,
      amount: payment.amount,
      currency: payment.currency || 'INR',
      name: 'QueueSense',
      description: `Order ${order.bill_number}`,
      order_id: payment.razorpay_order_id,
      prefill: { name: currentCustomer.name, contact: currentCustomer.phone },
      notes: { bill_number: order.bill_number },
      theme: { color: '#2563FF' },
      retry: { enabled: true },
      handler: (result) => verifyPayment(order, result),
      modal: {
        escape: true,
        confirm_close: true,
        ondismiss: () => {
          submitting = false;
          setButtonLoading(payButton, false);
          updatePayButton();
          showAlert(
            'warning',
            'Payment window closed',
            `Order ${order.bill_number} is saved as pending. It has not been marked paid.`,
            '<a class="btn btn-sm btn-outline" href="track.html">View order status</a>'
          );
        }
      }
    });

    checkout.on('payment.failed', (failure) => {
      submitting = false;
      setButtonLoading(payButton, false);
      updatePayButton();
      const reason = failure?.error?.description || 'The payment attempt failed.';
      showAlert(
        'error',
        'Payment failed',
        `${reason} Order ${order.bill_number} is still pending and was not marked paid.`,
        '<a class="btn btn-sm btn-outline" href="track.html">View order status</a>'
      );
    });

    checkout.open();
    setButtonLoading(payButton, false);
    submitting = false;
    updatePayButton();
  } catch (error) {
    handlePaymentIssue(order, error.message || 'Could not open the payment window.', 'error');
  }
}

function handlePaymentIssue(order, message, type) {
  submitting = false;
  setButtonLoading(payButton, false);
  updatePayButton();
  showAlert({
    warning: 'warning',
    error: 'error'
  }[type] || 'error', type === 'warning' ? 'Payment not completed' : 'Payment window error', `${message} Order ${order.bill_number} is saved as pending.`, '<a class="btn btn-sm btn-outline" href="track.html">View order status</a>');
}

async function verifyPayment(order, razorpayResponse) {
  showOverlay('Verifying your payment…', 'Confirming the transaction signature with Razorpay. Please keep this page open.');

  try {
    const result = await callApi('/api/verify-payment', {
      method: 'POST',
      body: {
        razorpay_order_id: razorpayResponse.razorpay_order_id,
        razorpay_payment_id: razorpayResponse.razorpay_payment_id,
        razorpay_signature: razorpayResponse.razorpay_signature
      }
    });

    updateRememberedOrder(order.bill_number, {
      payment_status: 'PAID',
      order_status: result.order?.order_status || 'PLACED'
    });

    clearCart();
    window.location.replace(`payment-result.html?bill=${encodeURIComponent(order.bill_number)}`);
  } catch (error) {
    hideOverlay();
    submitting = false;
    setButtonLoading(payButton, false);
    updatePayButton();
    showAlert(
      'error',
      'Payment could not be verified',
      `${error.message || 'Verification failed.'} Order ${order.bill_number} was saved but remains pending.`,
      '<a class="btn btn-sm btn-outline" href="track.html">View order status</a>'
    );
    toast('Payment verification failed. Your order is pending.', 'error');
  }
}

function showOverlay(title, text) {
  if (!overlay) return;
  overlayTitle.textContent = title;
  overlayText.textContent = text;
  overlay.classList.remove('hidden');
}

function hideOverlay() {
  overlay?.classList.add('hidden');
}

function loadRazorpayScript() {
  return new Promise((resolve) => {
    if (window.Razorpay) return resolve(true);
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve(Boolean(window.Razorpay));
    script.onerror = () => resolve(false);
    document.head.appendChild(script);
    setTimeout(() => resolve(Boolean(window.Razorpay)), 9000);
  });
}