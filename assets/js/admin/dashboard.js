import { requireAdmin } from './admin.js';
import {
  icon,
  money,
  escapeHtml,
  formatDateTime,
  statusPill,
  paymentPill,
  setButtonLoading,
  debounce
} from '../ui.js';

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const STATUS_COLORS = {
  PLACED: '#2563FF',
  CONFIRMED: '#7C3AED',
  PREPARING: '#D97706',
  READY: '#0D9488',
  COMPLETED: '#64748B',
  CANCELLED: '#DC2626'
};
const STATUS_ORDER = ['PLACED', 'CONFIRMED', 'PREPARING', 'READY', 'COMPLETED', 'CANCELLED'];

let salesSeries = [];
let statusSeries = [];
let loading = false;
let queued = false;
let channel = null;
let supabaseClient = null;

const refreshBtn = document.getElementById('refreshDashboard');
const alertHost = document.getElementById('dashAlert');
const recentBody = document.getElementById('recentOrders');
const statusLegend = document.getElementById('statusLegend');

init();

async function init() {
  document.getElementById('dashDate').textContent = new Intl.DateTimeFormat('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Kolkata'
  }).format(new Date());

  const ctx = await requireAdmin();
  if (!ctx) return;

  supabaseClient = ctx.sb;

  refreshBtn.addEventListener('click', async () => {
    setButtonLoading(refreshBtn, true, 'Refreshing…');
    await load();
    setButtonLoading(refreshBtn, false);
  });

  const schedule = debounce(load, 900);
  channel = ctx.sb
    .channel('admin-dashboard-live')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, schedule)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'payments' }, schedule)
    .subscribe();

  window.addEventListener('resize', debounce(() => {
    drawSalesChart();
    drawStatusChart();
  }, 160));

  await load();
}

async function load() {
  if (loading) {
    queued = true;
    return;
  }
  loading = true;

  const sb = supabaseClient;
  if (!sb) {
    loading = false;
    return;
  }

  const todayKey = istKey(new Date());
  const startToday = new Date(`${todayKey}T00:00:00+05:30`).toISOString();

  const days = [];
  for (let i = 6; i >= 0; i -= 1) {
    const date = new Date(Date.now() - i * 86400000);
    const key = istKey(date);
    days.push({
      key,
      label: new Intl.DateTimeFormat('en-IN', { weekday: 'short', timeZone: 'Asia/Kolkata' }).format(
        new Date(`${key}T12:00:00+05:30`)
      ),
      value: 0
    });
  }
  const startWindow = new Date(`${days[0].key}T00:00:00+05:30`).toISOString();

  try {
    const [total, today, revenue, available, pending, chartRows, statusRows, recent] = await Promise.all([
      sb.from('orders').select('*', { count: 'exact', head: true }),
      sb.from('orders').select('*', { count: 'exact', head: true }).gte('created_at', startToday),
      sb.from('orders').select('total_amount').eq('payment_status', 'PAID').limit(5000),
      sb.from('menu_items').select('*', { count: 'exact', head: true }).eq('is_available', true),
      sb
        .from('orders')
        .select('*', { count: 'exact', head: true })
        .in('order_status', ['PLACED', 'CONFIRMED', 'PREPARING', 'READY']),
      sb
        .from('orders')
        .select('created_at, total_amount, payment_status')
        .gte('created_at', startWindow)
        .order('created_at', { ascending: true })
        .limit(2000),
      sb.from('orders').select('order_status').limit(1000),
      sb
        .from('orders')
        .select(
          'bill_number, customer_name, customer_phone, total_amount, payment_status, order_status, created_at, order_items(quantity)'
        )
        .order('created_at', { ascending: false })
        .limit(6)
    ]);

    const firstError = [total, today, revenue, available, pending, chartRows, statusRows, recent].find(
      (result) => result.error
    );
    if (firstError) throw firstError.error;

    document.getElementById('statTotalOrders').textContent = String(total.count ?? 0);
    document.getElementById('statTodayOrders').textContent = String(today.count ?? 0);
    document.getElementById('statRevenue').textContent = money(
      (revenue.data || []).reduce((sum, row) => sum + Number(row.total_amount || 0), 0)
    );
    document.getElementById('statAvailable').textContent = String(available.count ?? 0);
    document.getElementById('statPending').textContent = String(pending.count ?? 0);

    for (const row of chartRows.data || []) {
      if (row.payment_status !== 'PAID') continue;
      const key = istKey(new Date(row.created_at));
      const bucket = days.find((day) => day.key === key);
      if (bucket) bucket.value += Number(row.total_amount || 0);
    }
    salesSeries = days;

    const counts = {};
    for (const row of statusRows.data || []) {
      counts[row.order_status] = (counts[row.order_status] || 0) + 1;
    }
    statusSeries = STATUS_ORDER.map((status) => ({
      status,
      value: counts[status] || 0,
      color: STATUS_COLORS[status]
    })).filter((entry) => entry.value > 0);

    const statusTotal = (statusRows.data || []).length;
    document.getElementById('statusCaption').textContent = `${statusTotal} ${statusTotal === 1 ? 'order' : 'orders'} sampled`;

    renderRecent(recent.data || []);
    paintStatusLegend();
    drawSalesChart();
    drawStatusChart();

    alertHost.innerHTML = '';
  } catch (error) {
    console.error('[dashboard]', error);
    alertHost.innerHTML = `
      <div class="alert alert-error" style="margin-bottom:18px">
        ${icon('alert', 18)}
        <div style="flex:1"><strong>Could not load dashboard data.</strong>
          <div style="margin-top:2px">${escapeHtml(error.message || 'Unknown error')}</div></div>
        <button class="btn btn-sm btn-outline" type="button" id="dashRetry">Retry</button>
      </div>`;
    document.getElementById('dashRetry')?.addEventListener('click', () => load());
  } finally {
    loading = false;
    if (queued) {
      queued = false;
      load();
    }
  }
}

function renderRecent(rows) {
  document.getElementById('recentMeta').textContent = rows.length ? `Latest ${rows.length}` : '';

  if (!rows.length) {
    recentBody.innerHTML = `<tr><td colspan="7" class="table-empty">No orders yet. New orders will appear here in real time.</td></tr>`;
    return;
  }

  recentBody.innerHTML = rows
    .map((order) => {
      const count = Array.isArray(order.order_items)
        ? order.order_items.reduce((sum, item) => sum + Number(item.quantity || 0), 0)
        : 0;
      return `
        <tr>
          <td class="cell-bill">${escapeHtml(order.bill_number)}</td>
          <td>
            <div class="cell-strong">${escapeHtml(order.customer_name)}</div>
            <div class="cell-sub">${escapeHtml(order.customer_phone)}</div>
          </td>
          <td>${count}</td>
          <td class="cell-strong">${money(order.total_amount)}</td>
          <td>${paymentPill(order.payment_status)}</td>
          <td>${statusPill(order.order_status)}</td>
          <td><div class="cell-sub" style="margin:0">${formatDateTime(order.created_at)}</div></td>
        </tr>`;
    })
    .join('');
}

function istKey(date) {
  const shifted = new Date(date.getTime() + IST_OFFSET_MS);
  const pad = (n) => String(n).padStart(2, '0');
  return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}`;
}

function setupCanvas(canvas) {
  const rect = canvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(rect.width * dpr);
  canvas.height = Math.round(rect.height * dpr);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, rect.width, rect.height);
  return { ctx, width: rect.width, height: rect.height };
}

function drawSalesChart() {
  const canvas = document.getElementById('salesChart');
  if (!canvas || !salesSeries.length) return;
  const setup = setupCanvas(canvas);
  if (!setup) return;

  const { ctx, width: W, height: H } = setup;
  const pad = { left: 46, right: 14, top: 14, bottom: 30 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const rawMax = Math.max(...salesSeries.map((day) => day.value), 1);
  const max = niceMax(rawMax);

  ctx.font = '11px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillStyle = '#94A3B8';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';

  for (let i = 0; i <= 4; i += 1) {
    const y = pad.top + (plotH / 4) * i;
    const value = max - (max / 4) * i;
    ctx.strokeStyle = '#EEF2F7';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(pad.left, Math.round(y) + 0.5);
    ctx.lineTo(W - pad.right, Math.round(y) + 0.5);
    ctx.stroke();
    ctx.fillText(compactCurrency(value), pad.left - 8, y);
  }

  const step = salesSeries.length > 1 ? plotW / (salesSeries.length - 1) : 0;
  const points = salesSeries.map((day, index) => ({
    x: pad.left + step * index,
    y: pad.top + plotH - (day.value / max) * plotH
  }));

  const gradient = ctx.createLinearGradient(0, pad.top, 0, pad.top + plotH);
  gradient.addColorStop(0, 'rgba(37, 99, 255, 0.18)');
  gradient.addColorStop(1, 'rgba(37, 99, 255, 0.01)');

  ctx.beginPath();
  ctx.moveTo(points[0].x, pad.top + plotH);
  points.forEach((point) => ctx.lineTo(point.x, point.y));
  ctx.lineTo(points[points.length - 1].x, pad.top + plotH);
  ctx.closePath();
  ctx.fillStyle = gradient;
  ctx.fill();

  ctx.beginPath();
  points.forEach((point, index) => {
    if (index === 0) ctx.moveTo(point.x, point.y);
    else ctx.lineTo(point.x, point.y);
  });
  ctx.strokeStyle = '#2563FF';
  ctx.lineWidth = 2.5;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.stroke();

  points.forEach((point) => {
    ctx.beginPath();
    ctx.arc(point.x, point.y, 3.6, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.strokeStyle = '#2563FF';
    ctx.lineWidth = 2.2;
    ctx.stroke();
  });

  ctx.fillStyle = '#94A3B8';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.font = '10.5px "Plus Jakarta Sans", system-ui, sans-serif';
  salesSeries.forEach((day, index) => {
    ctx.fillText(day.label, points[index].x, pad.top + plotH + 10);
  });
}

function drawStatusChart() {
  const canvas = document.getElementById('statusChart');
  if (!canvas) return;
  const setup = setupCanvas(canvas);
  if (!setup) return;

  const { ctx, width: W, height: H } = setup;
  const total = statusSeries.reduce((sum, entry) => sum + entry.value, 0);
  const cx = W / 2;
  const cy = H / 2 - 2;
  const radius = Math.max(40, Math.min(W, H) / 2 - 18);
  const thickness = Math.max(16, Math.min(30, radius * 0.34));
  const ringRadius = radius - thickness / 2;

  ctx.beginPath();
  ctx.arc(cx, cy, ringRadius, 0, Math.PI * 2);
  ctx.strokeStyle = '#EEF2F7';
  ctx.lineWidth = thickness;
  ctx.stroke();

  if (total > 0) {
    const gap = 0.035;
    let angle = -Math.PI / 2;
    statusSeries.forEach((entry) => {
      const sweep = (entry.value / total) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(cx, cy, ringRadius, angle + gap / 2, angle + Math.max(sweep - gap / 2, gap * 0.6));
      ctx.strokeStyle = entry.color;
      ctx.lineWidth = thickness;
      ctx.lineCap = 'round';
      ctx.stroke();
      angle += sweep;
    });
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#0F172A';
  ctx.font = '800 24px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(String(total), cx, cy - 8);
  ctx.fillStyle = '#64748B';
  ctx.font = '600 11px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(total === 1 ? 'order' : 'orders', cx, cy + 15);
}

function paintStatusLegend() {
  if (!statusSeries.length) {
    statusLegend.innerHTML = '<span>No orders yet</span>';
    return;
  }
  statusLegend.innerHTML = statusSeries
    .map(
      (entry) => `<span><span class="legend-dot" style="background:${entry.color}"></span>
        ${escapeHtml(statusLabel(entry.status))}
        <strong style="color:var(--ink);font-weight:700">${entry.value}</strong></span>`
    )
    .join('');
}

function statusLabel(status) {
  return status.charAt(0) + status.slice(1).toLowerCase();
}

function niceMax(value) {
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const normalized = value / magnitude;
  const step = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 2.5 ? 2.5 : normalized <= 5 ? 5 : 10;
  return step * magnitude;
}

function compactCurrency(value) {
  if (value >= 100000) return `₹${(value / 100000).toFixed(1)}L`;
  if (value >= 1000) return `₹${Math.round(value / 1000)}k`;
  return `₹${Math.round(value)}`;
}