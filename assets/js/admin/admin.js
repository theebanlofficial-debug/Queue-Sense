import { getSupabase } from '../supabase.js';
import { icon, hydrateIcons, initials, escapeHtml } from '../ui.js';

const NAV_ITEMS = [
  { section: 'Overview' },
  { key: 'dashboard', href: 'index.html', label: 'Dashboard', icon: 'dashboard' },
  { key: 'orders', href: 'orders.html', label: 'Orders', icon: 'receipt' },
  { key: 'payments', href: 'payments.html', label: 'Payments', icon: 'cards' },
  { section: 'Catalogue' },
  { key: 'menu', href: 'menu.html', label: 'Menu management', icon: 'utensils' },
  { key: 'add-food', href: 'add-food.html', label: 'Add food', icon: 'plus' },
  { section: 'Storefront' },
  { key: 'storefront', href: '../index.html', label: 'View storefront', icon: 'external' }
];

let shellMounted = false;

export async function requireAdmin() {
  const gate = document.getElementById('authGate');

  try {
    const sb = await getSupabase();
    const {
      data: { session }
    } = await sb.auth.getSession();

    if (!session) {
      window.location.replace('login.html');
      return null;
    }

    const { data: profile, error } = await sb
      .from('profiles')
      .select('id, name, email, role')
      .eq('id', session.user.id)
      .maybeSingle();

    if (error) throw error;

    if (!profile || profile.role !== 'admin') {
      await sb.auth.signOut();
      window.location.replace('login.html?error=forbidden');
      return null;
    }

    sessionStorage.setItem('qs_admin_profile_v1', JSON.stringify({ name: profile.name, email: profile.email }));

    if (!shellMounted) {
      mountShell(sb, profile);
      shellMounted = true;
      gate?.remove();
    }

    return { sb, profile, session };
  } catch (error) {
    console.error('[admin]', error);
    if (gate) {
      gate.innerHTML = `
        <div class="auth-gate-inner">
          <div class="empty-icon" style="margin-bottom:16px">${icon('shield', 26)}</div>
          <h2 style="font-size:19px;letter-spacing:-.02em">Admin console unavailable</h2>
          <p style="margin-top:8px">${escapeHtml(error.message || 'Could not verify your admin session.')}</p>
          <p style="margin-top:8px">Make sure the app is running with <code>npx vercel dev</code> and Supabase environment variables are set.</p>
          <a class="btn btn-outline btn-sm" href="login.html" style="margin-top:18px">Retry sign in</a>
        </div>`;
    }
    return null;
  }
}

function mountShell(sb, profile) {
  const page = document.body.dataset.adminPage || 'dashboard';
  const title = document.body.dataset.adminTitle || 'Dashboard';

  const nav = NAV_ITEMS.map((item) => {
    if (item.section) return `<div class="side-section">${item.section}</div>`;
    const active = item.key === page ? 'active' : '';
    const isExternal = item.key === 'storefront';
    return `<a class="side-link ${active}" href="${item.href}" ${item.key === page ? 'aria-current="page"' : ''} ${isExternal ? 'target="_blank" rel="noopener"' : ''}>
      ${icon(item.icon, 17)} ${item.label}
    </a>`;
  }).join('');

  const sidebar = document.getElementById('adminSidebar');
  if (sidebar) {
    sidebar.innerHTML = `
      <div class="sidebar-head">
        <a class="brand" href="index.html" aria-label="QueueSense admin home">
          <span class="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <path d="M4.5 5.5A2.5 2.5 0 0 1 7 3h10a2.5 2.5 0 0 1 2.5 2.5v13.2l-2.5-1.7-2.5 1.7-2.5-1.7-2.5 1.7-2.5-1.7V5.5Z"/>
              <path d="M8.5 8h7M8.5 11.5h4.5"/>
            </svg>
          </span>
          <span>QueueSense<small>Admin console</small></span>
        </a>
      </div>
      <nav class="side-nav" aria-label="Admin navigation">${nav}</nav>
      <div class="sidebar-foot">
        <div class="side-user">
          <span class="avatar">${initials(profile.name)}</span>
          <div>
            <div class="u-name">${escapeHtml(profile.name || 'Admin')}</div>
            <div class="u-role">${escapeHtml(profile.email || '')}</div>
          </div>
          <button class="btn btn-ghost btn-icon signout-btn" type="button" id="adminSignOut" aria-label="Sign out" title="Sign out">${icon('logout', 17)}</button>
        </div>
      </div>`;
  }

  const topbar = document.getElementById('adminTopbar');
  if (topbar) {
    topbar.innerHTML = `
      <button class="menu-toggle-admin" type="button" id="adminMenuToggle" aria-label="Open admin menu">${icon('bars', 19)}</button>
      <div>
        <h1>${escapeHtml(title)}</h1>
        <span class="crumb">Admin console / ${escapeHtml(title)}</span>
      </div>
      <div class="topbar-actions">
        <a class="btn btn-outline btn-sm" href="../index.html" target="_blank" rel="noopener">${icon('external', 14)} Storefront</a>
        <span class="avatar" title="${escapeHtml(profile.name || 'Admin')}">${initials(profile.name)}</span>
      </div>`;
  }

  let overlay = document.getElementById('sidebarOverlay');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.className = 'sidebar-overlay';
    overlay.id = 'sidebarOverlay';
    document.body.appendChild(overlay);
  }

  const toggle = document.getElementById('adminMenuToggle');
  const closeSidebar = () => {
    sidebar?.classList.remove('open');
    overlay.classList.remove('show');
  };

  toggle?.addEventListener('click', () => {
    const open = sidebar?.classList.toggle('open');
    overlay.classList.toggle('show', Boolean(open));
  });

  overlay.addEventListener('click', closeSidebar);
  sidebar?.querySelectorAll('.side-link').forEach((link) => link.addEventListener('click', closeSidebar));

  document.getElementById('adminSignOut')?.addEventListener('click', async () => {
    await sb.auth.signOut();
    sessionStorage.removeItem('qs_admin_profile_v1');
    window.location.replace('login.html');
  });

  hydrateIcons();
}