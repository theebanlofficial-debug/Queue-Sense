import { readStorage, writeStorage } from './ui.js';
import { STORAGE_KEYS } from './constants.js';

const MAX_QTY = 20;

export function getCart() {
  const cart = readStorage(STORAGE_KEYS.cart, []);
  if (!Array.isArray(cart)) return [];
  return cart.filter(
    (item) => item && typeof item.id === 'string' && Number.isFinite(Number(item.quantity)) && Number(item.quantity) > 0
  );
}

export function saveCart(items) {
  writeStorage(STORAGE_KEYS.cart, items);
  emitChange();
}

function emitChange() {
  window.dispatchEvent(new CustomEvent('qs:cart-updated'));
}

export function addToCart(menuItem, quantity = 1) {
  if (!menuItem || !menuItem.id) return null;
  if (menuItem.is_available === false) return null;

  const cart = getCart();
  const existing = cart.find((item) => item.id === menuItem.id);

  if (existing) {
    existing.quantity = Math.min(MAX_QTY, existing.quantity + quantity);
  } else {
    cart.push({
      id: menuItem.id,
      name: menuItem.name,
      price: Number(menuItem.price),
      image_url: menuItem.image_url || null,
      is_veg: Boolean(menuItem.is_veg),
      category: menuItem.category || '',
      is_available: menuItem.is_available !== false,
      quantity: Math.min(MAX_QTY, Math.max(1, Number(quantity) || 1))
    });
  }

  saveCart(cart);
  return existing ? existing.quantity : quantity;
}

export function setQuantity(id, quantity) {
  const cart = getCart();
  const item = cart.find((entry) => entry.id === id);
  if (!item) return;

  const next = Math.round(Number(quantity));
  if (!Number.isFinite(next) || next <= 0) {
    removeFromCart(id);
    return;
  }

  item.quantity = Math.min(MAX_QTY, next);
  saveCart(cart);
}

export function incrementItem(id) {
  const item = getCart().find((entry) => entry.id === id);
  if (item) setQuantity(id, item.quantity + 1);
}

export function decrementItem(id) {
  const item = getCart().find((entry) => entry.id === id);
  if (item) setQuantity(id, item.quantity - 1);
}

export function removeFromCart(id) {
  saveCart(getCart().filter((item) => item.id !== id));
}

export function clearCart() {
  saveCart([]);
}

export function cartCount() {
  return getCart().reduce((sum, item) => sum + item.quantity, 0);
}

export function cartSubtotal(items = getCart()) {
  return Math.round(items.reduce((sum, item) => sum + Number(item.price) * item.quantity, 0) * 100) / 100;
}

export function cartTotals(items = getCart(), taxRate = 0.05) {
  const subtotal = cartSubtotal(items);
  const tax = Math.round(subtotal * taxRate * 100) / 100;
  const total = Math.round((subtotal + tax) * 100) / 100;
  return { subtotal, tax, total, taxRate };
}

export function updateCartBadge() {
  const badges = document.querySelectorAll('[data-cart-badge]');
  const count = cartCount();
  badges.forEach((badge) => {
    badge.textContent = count > 99 ? '99+' : String(count);
    badge.classList.toggle('show', count > 0);
    if (count > 0) {
      badge.classList.remove('bump');
      // Restart the bump animation.
      void badge.offsetWidth;
      badge.classList.add('bump');
    }
  });
  return count;
}

/**
 * Refresh cart snapshots (name, price, image, availability) from the live menu.
 * Removed dishes are dropped, sold-out dishes stay visible but are flagged.
 */
export async function reconcileCart(supabase) {
  const cart = getCart();
  if (!cart.length) return { items: [], removed: 0, unavailable: [] };

  const ids = [...new Set(cart.map((item) => item.id))];
  const { data, error } = await supabase
    .from('menu_items')
    .select('id,name,price,image_url,is_veg,is_available,category')
    .in('id', ids);

  if (error) throw error;

  const freshById = new Map((data || []).map((row) => [row.id, row]));
  let removed = 0;
  const unavailable = [];
  const next = [];

  cart.forEach((item) => {
    const fresh = freshById.get(item.id);
    if (!fresh) {
      removed += 1;
      return;
    }
    const merged = {
      ...item,
      name: fresh.name,
      price: Number(fresh.price),
      image_url: fresh.image_url,
      is_veg: Boolean(fresh.is_veg),
      category: fresh.category,
      is_available: Boolean(fresh.is_available)
    };
    if (!merged.is_available) unavailable.push(merged.name);
    next.push(merged);
  });

  saveCart(next);
  return { items: next, removed, unavailable };
}