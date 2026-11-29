import { icon, hydrateIcons } from './ui.js';
import { updateCartBadge } from './cart.js';
import { MP } from './constants.js';

const logoMark = `
  <span class="brand-mark" aria-hidden="true">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
      <path d="M4.5 5.5A2.5 2.5 0 0 1 7 3h10a2.5 2.5 0 0 1 2.5 2.5v13.2l-2.5-1.7-2.5 1.7-2.5-1.7-2.5 1.7-2.5-1.7V5.5Z"/>
      <path d="M8.5 8h7M8.5 11.5h4.5"/>
    </svg>
  </span>`;

function renderHeader(activePage) {
  const link = (page, href, label) =>
    `<a class="nav-link ${activePage === page ? 'active' : ''}" href="${href}" ${activePage === page ? 'aria-current="page"' : ''}>${label}</a>`;

  return `
  <header class="site-header">
    <div class="container header-inner">
      <a class="brand" href="index.html" aria-label="QueueSense home">
        ${logoMark}
        <span>QueueSense<small>Smart food court</small></span>
      </a>
      <nav class="site-nav" aria-label="Main navigation">
        ${link('home', 'index.html', 'Home')}
        ${link('menu', 'menu.html', 'Menu')}
        ${link('my-orders', 'my-orders.html', 'My Orders')}
      </nav>
      <div class="header-actions">
        <a class="cart-button" href="cart.html" aria-label="Shopping cart">
          ${icon('cart', 19)}
          <span class="cart-badge" data-cart-badge>0</span>
        </a>
        <a class="btn btn-outline btn-sm admin-link" href="admin/login.html">${icon('shield', 15)} Admin</a>
        <button class="nav-toggle" type="button" id="navToggle" aria-label="Open menu" aria-controls="mobilePanel" aria-expanded="false">
          ${icon('bars', 20)}
        </button>
      </div>
    </div>
    <div class="mobile-panel" id="mobilePanel">
      ${link('home', 'index.html', 'Home')}
      ${link('menu', 'menu.html', 'Menu')}
      ${link('my-orders', 'my-orders.html', 'My Orders')}
      ${link('track', 'track.html', 'Track an order')}
      ${link('cart', 'cart.html', 'Cart')}
      <a class="nav-link" href="admin/login.html">${icon('shield', 15)} Admin portal</a>
    </div>
  </header>`;
}

function renderFooter() {
  const year = new Date().getFullYear();
  return `
  <footer class="site-footer">
    <div class="container">
      <div class="footer-grid">
        <div>
          <a class="brand" href="index.html">${logoMark}<span>QueueSense<small>Smart food court</small></span></a>
          <p class="footer-about">Fast, cashless ordering for campus food courts. Browse the menu, pay securely and pick up your order without standing in a queue.</p>
        </div>
        <div class="footer-col">
          <h4>Explore</h4>
          <a href="index.html">Home</a>
          <a href="menu.html">Menu</a>
          <a href="track.html">Track order</a>
          <a href="my-orders.html">My orders</a>
        </div>
        <div class="footer-col">
          <h4>Counter</h4>
          <p>${MP.address}</p>
          <p>${MP.hours}</p>
          <p>${MP.phone}</p>
        </div>
        <div class="footer-col">
          <h4>For staff</h4>
          <a href="admin/login.html">Admin login</a>
          <a href="admin/index.html">Dashboard</a>
          <a href="admin/orders.html">Order queue</a>
          <span class="footer-pill">${icon('shield', 12)} Razorpay verified payments</span>
        </div>
      </div>
      <div class="footer-bottom">
        <span>© ${year} QueueSense. Built for faster food courts.</span>
        <span class="footer-pill">${icon('lock', 12)} Secure checkout · Supabase + Razorpay</span>
      </div>
    </div>
  </footer>`;
}

export function mountSite() {
  const activePage = document.body.dataset.page || '';

  const headerHost = document.getElementById('site-header');
  const footerHost = document.getElementById('site-footer');
  if (headerHost) headerHost.innerHTML = renderHeader(activePage);
  if (footerHost) footerHost.innerHTML = renderFooter();

  const toggle = document.getElementById('navToggle');
  const panel = document.getElementById('mobilePanel');

  if (toggle && panel) {
    toggle.addEventListener('click', () => {
      const open = panel.classList.toggle('open');
      toggle.setAttribute('aria-expanded', String(open));
      toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    });

    panel.querySelectorAll('a').forEach((link) => {
      link.addEventListener('click', () => {
        panel.classList.remove('open');
        toggle.setAttribute('aria-expanded', 'false');
      });
    });

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && panel.classList.contains('open')) {
        panel.classList.remove('open');
        toggle.setAttribute('aria-expanded', 'false');
        toggle.focus();
      }
    });
  }

  updateCartBadge();
  window.addEventListener('qs:cart-updated', updateCartBadge);
  window.addEventListener('storage', (event) => {
    if (event.key === 'qs_cart_v1') updateCartBadge();
  });

  hydrateIcons();
}