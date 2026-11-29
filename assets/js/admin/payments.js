import { requireAdmin } from './admin.js';
import {
  icon,
  money,
  escapeHtml,
  formatDateTime,
  paymentPill,
  toast,
  debounce,
  setButtonLoading
} from '../ui.js';

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

const alertHost = document.getElementById('paymentsAlert');
const tbody = document.getElementById('paymentRows');
const meta = document.getElementById('paymentsMeta');
const searchInput = document.getElementById('paymentSearch');
const methodSelect = document.getElementById('paymentMethodFilter');
const statusSelect = document.getElementById('paymentStatusFilter');
const rangeSelect = document.getElementById('paymentRange');
const refreshBtn = document.getElementById('paymentsRefresh');
const exportBtn = document.getElementById('exportPayments');

let supabase = null;
let payments = [];
let isLoading = false;
let queued = false;
let query = '';
let methodFilter = 'all';
let statusFilter = 'all';
let rangeFilter = 'all';

init();

async function init() {
  const ctx = await requireAdmin();
  if (!ctx) return;
  supabase = ctx.sb;

  searchInput.addEventListener(
    'input',
    debounce(() => {
      query = searchInput.value.trim().toLowerCase();
      render();
    }, 160)
  );
  methodSelect.addEventListener('change', () => {
    methodFilter = methodSelect.value;
    render();
  });
  statusSelect.addEventListener('change', () => {
    statusFilter = statusSelect.value;
    render();
  });
  rangeSelect.addEventListener('change', () => {
    rangeFilter = rangeSelect.value;
    render();
  });

  refreshBtn.addEventListener('click', async () => {
    setButtonLoading(refreshBtn, true, 'Refreshing…');
    await load();
    setButtonLoading(refreshBtn, false);
  });

  exportBtn.addEventListener('click', exportCsv);

  const schedule = debounce(load, 500);
  supabase
    .channel('admin-payments-live')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'payments' }, schedule)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, schedule)
    .subscribe();

  await load();
}

async function load() {
  if (isLoading) {
    queued = true;
    return;
  }
  isLoading = true;

  try {
    const { data, error } = await supabase
      .from('payments')
      .select(
        'id, order_id, payment_method, transaction_id, amount, payment_status, created_at, orders(bill_number, customer_name, customer_phone)'
      )
      .order('created_at', { ascending: false })
      .limit(500);

    if (error) throw error;

    payments = data || [];
    alertHost.innerHTML = '';
    render();
  } catch (error) {
    console.error('[admin-payments]', error);
    alertHost.innerHTML = `
      <div class="alert alert-error" style="margin-bottom:18px">
        ${icon('alert', 18)}
        <div style="flex:1"><strong>Could not load payments.</strong>
          <div style="margin-top:2px">${escapeHtml(error.message || 'Unknown error')}</div></div>
        <button class="btn btn-sm btn-outline" type="button" id="paymentsRetry">Retry</button>
      </div>`;
    document.getElementById('paymentsRetry')?.addEventListener('click', () => {
      alertHost.innerHTML = '';
      load();
    });
    tbody.innerHTML = `<tr><td colspan="7" class="table-empty">Payments could not be loaded.</td></tr>`;
    meta.textContent = '—';
  } finally {
    isLoading = false;
    if (queued) {
      queued = false;
      load();
    }
  }
}

function render() {
  const todayKey = istKey(new Date());
  const collected = payments
    .filter((payment) => payment.payment_status === 'PAID')
    .reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
  const todayCollected = payments
    .filter((payment) => payment.payment_status === 'PAID' && istKey(new Date(payment.created_at)) === todayKey)
    .reduce((sum, payment) => sum + Number(payment.amount || 0), 0);

  document.getElementById('payStatCollected').textContent = money(collected);
  document.getElementById('payStatToday').textContent = money(todayCollected);
  document.getElementById('payStatCount').textContent = String(payments.length);

  const rows = filteredPayments();
  meta.textContent = `${rows.length} of ${payments.length} records`;

  if (!rows.length) {
    tbody.innerHTML = `<tr><td colspan="7" class="table-empty">${
      payments.length
        ? 'No payments match these filters.'
        : 'No verified payments yet. Records are created by the payment server after Razorpay verification.'
    }</td></tr>`;
    return;
  }

  tbody.innerHTML = rows
    .map((payment) => {
      const order = payment.orders || {};
      return `
        <tr>
          <td class="cell-bill">${escapeHtml(order.bill_number || '—')}</td>
          <td>
            <div class="cell-strong">${escapeHtml(order.customer_name || 'Guest')}</div>
            <div class="cell-sub">${escapeHtml(order.customer_phone || '')}</div>
          </td>
          <td class="cell-strong">${money(payment.amount)}</td>
          <td>${escapeHtml(methodLabel(payment.payment_method))}</td>
          <td>${paymentPill(payment.payment_status)}</td>
          <td><span class="mono" style="font-size:11.5px;word-break:break-all">${escapeHtml(payment.transaction_id)}</span></td>
          <td><div class="cell-sub" style="margin:0">${formatDateTime(payment.created_at)}</div></td>
        </tr>`;
    })
    .join('');
}

function filteredPayments() {
  const todayKey = istKey(new Date());
  const cutoff = Date.now() - 7 * 86400000;

  return payments.filter((payment) => {
    if (methodFilter !== 'all' && String(payment.payment_method || '').toLowerCase() !== methodFilter) return false;
    if (statusFilter !== 'all' && payment.payment_status !== statusFilter) return false;

    const created = new Date(payment.created_at);
    if (rangeFilter === 'today' && istKey(created) !== todayKey) return false;
    if (rangeFilter === '7d' && created.getTime() < cutoff) return false;

    if (query) {
      const order = payment.orders || {};
      const haystack = `${order.bill_number || ''} ${order.customer_name || ''} ${order.customer_phone || ''} ${
        payment.transaction_id || ''
      }`.toLowerCase();
      if (!haystack.includes(query)) return false;
    }
    return true;
  });
}

function exportCsv() {
  const rows = filteredPayments();
  if (!rows.length) {
    toast('There are no payment records to export.', 'warning');
    return;
  }

  const header = ['Bill number', 'Customer', 'Phone', 'Amount (INR)', 'Method', 'Status', 'Transaction reference', 'Date'];
  const lines = [header.map(csvCell).join(',')];

  rows.forEach((payment) => {
    const order = payment.orders || {};
    lines.push(
      [
        order.bill_number || '',
        order.customer_name || '',
        order.customer_phone || '',
        Number(payment.amount || 0).toFixed(2),
        methodLabel(payment.payment_method),
        payment.payment_status,
        payment.transaction_id || '',
        new Date(payment.created_at).toISOString()
      ]
        .map(csvCell)
        .join(',')
    );
  });

  const blob = new Blob([`\ufeff${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `queuesense-payments-${istKey(new Date())}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast(`Exported ${rows.length} payment records`, 'success');
}

function csvCell(value) {
  let text = String(value ?? '');
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

function methodLabel(method) {
  const labels = { razorpay: 'Razorpay', card: 'Card', upi: 'UPI', netbanking: 'Netbanking', wallet: 'Wallet' };
  const key = String(method || '').toLowerCase();
  return labels[key] || method || '—';
}

function istKey(date) {
  const shifted = new Date(date.getTime() + IST_OFFSET_MS);
  const pad = (n) => String(n).padStart(2, '0');
  return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}`;
}