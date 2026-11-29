import { mountSite } from './site.js';
import { getSupabase, fetchPublicConfig, SetupError } from './supabase.js';
import { getCart, setQuantity, removeFromCart, clearCart, cartTotals, reconcileCart } from './cart.js';
import { icon, money, escapeHtml, toast, confirmDialog } from './ui.js';

mountSite();

const host = document.getElementById('cartContent');
let taxRate = 0.05;
let items = [];
let blockedMessage = '';
let offlineMessage = '';
let offline = false;
let bound = false;

host.addEventListener('click', handleClick);
boot();

async function boot() {
  host.innerHTML = `
    <div class="panel">
      <div class="panel-body">
        <div class="skeleton" style="height:92px;margin-bottom:14px"></div>
        <div class="skeleton" style="height:92px"></div>
      </div>
    </div>`;

  try {
    const config = await fetchPublicConfig().catch(() => null);
    if (config && Number.isFinite(Number(config.taxRate))) taxRate = Number(config.taxRate);

    const supabase = await getSupabase();
    const result = await reconcileCart(supabase);

    items = result.items;
    offline = false;
    offlineMessage = '';
    blockedMessage = result.unavailable.length
      ? `${result.unavailable.join(', ')} ${result.unavailable.length === 1 ? 'is' : 'are'} sold out. Remove ${result.unavailable.length === 1 ? 'it' : 'them'} to continue.`
      : '';

    render();

    if (result.removed) {
      toast(`${result.removed} ${result.removed === 1 ? 'item was' : 'items were'} removed because they are no longer on the menu.`, 'info');
    }
  } catch (error) {
    items = getCart();
    offline = true;
    blockedMessage = '';
    offlineMessage =
      error instanceof SetupError
        ? 'Live menu data is unavailable. Start the app with "npx vercel dev" and check your Supabase configuration.'
        : `We could not refresh live prices. ${error.message || 'Please retry.'}`;
    render();
  }
}

function handleClick(event) {
  const inc = event.target.closest('[data-inc]');
  const dec = event.target.closest('[data-dec]');
  const remove = event.target.closest('[data-remove]');
  const retry = event.target.closest('[data-retry]');
  const clear = event.target.closest('[data-clear-cart]');

  if (inc) {
    const item = items.find((entry) => entry.id === inc.dataset.inc);
    if (item) {
      setQuantity(item.id, item.quantity + 1);
      items = getCart();
      render();
    }
    return;
  }

  if (dec) {
    const item = items.find((entry) => entry.id === dec.dataset.dec);
    if (item) {
      if (item.quantity <= 1) {
        removeFromCart(item.id);
        toast(`${item.name} removed from cart`, 'info');
      } else {
        setQuantity(item.id, item.quantity - 1);
      }
      items = getCart();
      render();
    }
    return;
  }

  if (remove) {
    const item = items.find((entry) => entry.id === remove.dataset.remove);
    removeFromCart(remove.dataset.remove);
    items = getCart();
    render();
    if (item) toast(`${item.name} removed from cart`, 'info');
    return;
  }

  if (retry) {
    boot();
    return;
  }

  if (clear) {
    confirmDialog({
      title: 'Clear your cart?',
      message: 'This removes every dish from your cart. You can always add them again from the menu.',
      confirmText: 'Clear cart',
      danger: true
    }).then((confirmed) => {
      if (!confirmed) return;
      clearCart();
      items = [];
      render();
      toast('Cart cleared', 'info');
    });
  }
}

function render() {
  if (!items.length) {
    host.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">${icon('cart', 28)}</div>
        <h3>Your cart is empty</h3>
        <p>Add a few dishes from the menu and they will show up here.</p>
        <a class="btn btn-primary" href="menu.html">${icon('utensils', 16)} Browse the menu</a>
      </div>`;
    return;
  }

  const totals = cartTotals(items, taxRate);
  const count = items.reduce((sum, item) => sum + item.quantity, 0);
  const blocked = Boolean(blockedMessage) || offline;

  const alertHtml = offlineMessage
    ? `<div class="alert alert-warning" style="margin-bottom:18px">
        ${icon('alert', 18)}
        <div style="flex:1"><strong>Prices not refreshed.</strong> ${escapeHtml(offlineMessage)}</div>
        <button class="btn btn-sm btn-outline" type="button" data-retry>Retry</button>
      </div>`
    : blockedMessage
      ? `<div class="alert alert-warning" style="margin-bottom:18px">
          ${icon('alert', 18)}
          <div><strong>Some items are unavailable.</strong> ${escapeHtml(blockedMessage)}</div>
        </div>`
      : '';

  host.innerHTML = `
    ${alertHtml}
    <div class="cart-layout">
      <div class="panel">
        <div class="panel-head">
          <h2>Your items <span class="text-muted" style="font-weight:600;font-size:13px">· ${count} ${count === 1 ? 'item' : 'items'}</span></h2>
          <button class="btn btn-ghost btn-sm" type="button" data-clear-cart>${icon('trash', 14)} Clear cart</button>
        </div>
        <div class="cart-items">
          ${items.map(renderItem).join('')}
        </div>
      </div>

      <aside class="panel side-sticky summary-panel">
        <div class="panel-head"><h2 class="summary-title">Order summary</h2></div>
        <div class="panel-body">
          <div class="sum-row"><span>Subtotal</span><span>${money(totals.subtotal)}</span></div>
          <div class="sum-row"><span>GST (${Math.round(taxRate * 100)}%)</span><span>${money(totals.tax)}</span></div>
          <div class="sum-row"><span>Pickup at counter</span><span style="color:var(--success)">Free</span></div>
          <div class="sum-total"><span>Total payable</span><strong>${money(totals.total)}</strong></div>
          <div class="summary-note">
            ${icon('info', 16)}
            <span>Prices are confirmed again on our server at checkout. Nothing is charged until you complete payment.</span>
          </div>
          ${blocked
            ? `<button class="btn btn-primary btn-block btn-lg" type="button" disabled style="margin-top:18px">Resolve items to continue</button>`
            : `<a class="btn btn-primary btn-block btn-lg" href="checkout.html" style="margin-top:18px">Proceed to checkout ${icon('arrowRight', 16)}</a>`}
          <div class="secure-note">${icon('lock', 13)} Secure payment via Razorpay</div>
          <div class="text-center" style="margin-top:14px">
            <a class="back-link" href="menu.html">${icon('arrowLeft', 14)} Continue shopping</a>
          </div>
        </div>
      </aside>
    </div>`;
}

function renderItem(item) {
  const lineTotal = Math.round(Number(item.price) * item.quantity * 100) / 100;
  const thumb = item.image_url
    ? `<img class="cart-thumb" src="${escapeHtml(item.image_url)}" alt="${escapeHtml(item.name)}" width="82" height="82">`
    : `<div class="cart-thumb" style="display:grid;place-items:center;color:var(--muted-2)">${icon('utensils', 22)}</div>`;

  return `
    <div class="cart-item">
      ${thumb}
      <div>
        <div class="cart-name">
          <span class="diet-mark ${item.is_veg ? '' : 'nonveg'}" style="position:static;width:15px;height:15px;border-radius:5px" title="${item.is_veg ? 'Vegetarian' : 'Non-vegetarian'}"></span>
          ${escapeHtml(item.name)}
          ${item.is_available === false ? '<span class="pill pill-cancelled">Sold out</span>' : ''}
        </div>
        <div class="cart-unit">${money(item.price)} each · ${escapeHtml(item.category || 'Menu')}</div>
      </div>
      <div class="cart-line-right">
        <span class="cell-strong mono" style="font-size:15px">${money(lineTotal)}</span>
        <div style="display:flex;align-items:center;gap:6px">
          <div class="qty" role="group" aria-label="Quantity for ${escapeHtml(item.name)}">
            <button type="button" data-dec="${item.id}" aria-label="Decrease quantity">${icon('minus', 13)}</button>
            <span>${item.quantity}</span>
            <button type="button" data-inc="${item.id}" aria-label="Increase quantity" ${item.quantity >= 20 ? 'disabled' : ''}>${icon('plus', 13)}</button>
          </div>
          <button class="icon-btn" type="button" data-remove="${item.id}" aria-label="Remove ${escapeHtml(item.name)}">${icon('trash', 15)}</button>
        </div>
      </div>
    </div>`;
}