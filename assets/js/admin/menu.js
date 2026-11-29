import { requireAdmin } from './admin.js';
import {
  icon,
  money,
  escapeHtml,
  formatDateTime,
  toast,
  confirmDialog,
  debounce
} from '../ui.js';

const alertHost = document.getElementById('menuAlert');
const tbody = document.getElementById('menuRows');
const meta = document.getElementById('menuMeta');
const searchInput = document.getElementById('menuSearch');
const categorySelect = document.getElementById('menuCategory');
const availabilitySelect = document.getElementById('menuAvailability');

let supabase = null;
let items = [];
let query = '';
let category = '';
let availability = 'all';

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
  categorySelect.addEventListener('change', () => {
    category = categorySelect.value;
    render();
  });
  availabilitySelect.addEventListener('change', () => {
    availability = availabilitySelect.value;
    render();
  });

  tbody.addEventListener('click', onTableClick);

  const schedule = debounce(load, 500);
  supabase
    .channel('admin-menu-live')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'menu_items' }, schedule)
    .subscribe();

  await load();
}

async function load() {
  tbody.innerHTML = `<tr><td colspan="7" class="table-empty">Loading menu…</td></tr>`;

  const { data, error } = await supabase.from('menu_items').select('*').order('name', { ascending: true }).limit(500);

  if (error) {
    console.error('[admin-menu]', error);
    tbody.innerHTML = `<tr><td colspan="7" class="table-empty">Could not load menu items.</td></tr>`;
    meta.textContent = '—';
    alertHost.innerHTML = `
      <div class="alert alert-error" style="margin-bottom:18px">
        ${icon('alert', 18)}
        <div style="flex:1"><strong>Could not load the menu.</strong>
          <div style="margin-top:2px">${escapeHtml(error.message)}</div></div>
        <button class="btn btn-sm btn-outline" type="button" id="menuRetry">Retry</button>
      </div>`;
    document.getElementById('menuRetry')?.addEventListener('click', () => {
      alertHost.innerHTML = '';
      load();
    });
    return;
  }

  alertHost.innerHTML = '';
  items = data || [];
  buildCategoryOptions();
  render();
}

function buildCategoryOptions() {
  const categories = [...new Set(items.map((item) => item.category).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b)
  );
  categorySelect.innerHTML = [
    '<option value="">All categories</option>',
    ...categories.map((name) => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`)
  ].join('');
  if (categories.includes(category)) categorySelect.value = category;
  else {
    category = '';
    categorySelect.value = '';
  }
}

function visibleItems() {
  return items.filter((item) => {
    if (category && item.category !== category) return false;
    if (availability === 'available' && !item.is_available) return false;
    if (availability === 'hidden' && item.is_available) return false;
    if (query && !item.name.toLowerCase().includes(query)) return false;
    return true;
  });
}

function render() {
  const availableCount = items.filter((item) => item.is_available).length;
  document.getElementById('menuStatTotal').textContent = String(items.length);
  document.getElementById('menuStatAvailable').textContent = String(availableCount);
  document.getElementById('menuStatHidden').textContent = String(items.length - availableCount);

  const rows = visibleItems();
  meta.textContent = `${rows.length} of ${items.length} items`;

  if (!rows.length) {
    tbody.innerHTML = `<tr><td colspan="7" class="table-empty">${
      items.length
        ? 'No items match these filters. Try clearing the search or filters.'
        : 'No menu items yet. Use “Add food” to create your first dish.'
    }</td></tr>`;
    return;
  }

  tbody.innerHTML = rows
    .map((item) => {
      const img = item.image_url
        ? `<img class="thumb" src="${escapeHtml(item.image_url)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">`
        : `<span class="thumb" style="display:grid;place-items:center;color:var(--muted-2)">${icon('image', 18)}</span>`;

      return `
        <tr>
          <td>
            <div class="table-food">
              ${img}
              <div>
                <div class="cell-strong">${escapeHtml(item.name)}</div>
                <div class="cell-sub" style="max-width:280px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(item.description || '')}</div>
              </div>
            </div>
          </td>
          <td>${escapeHtml(item.category || '—')}</td>
          <td class="cell-strong">${money(item.price)}</td>
          <td><span class="diet-mark ${item.is_veg ? '' : 'nonveg'}" title="${item.is_veg ? 'Vegetarian' : 'Non-vegetarian'}"></span>
            <span class="cell-sub" style="display:inline;margin-left:4px">${item.is_veg ? 'Veg' : 'Non-veg'}</span></td>
          <td>
            <div class="switch-label">
              <button class="switch ${item.is_available ? 'on' : ''}" type="button" role="switch"
                aria-checked="${item.is_available}" aria-label="Toggle availability for ${escapeHtml(item.name)}"
                data-toggle="${item.id}"></button>
              <span>${item.is_available ? 'Available' : 'Paused'}</span>
            </div>
          </td>
          <td><div class="cell-sub" style="margin:0">${formatDateTime(item.updated_at || item.created_at)}</div></td>
          <td>
            <div class="actions-cell">
              <a class="btn btn-ghost btn-icon" href="edit-food.html?id=${encodeURIComponent(item.id)}" aria-label="Edit ${escapeHtml(item.name)}">${icon('edit', 16)}</a>
              <button class="btn btn-ghost btn-icon" type="button" data-delete="${item.id}" aria-label="Delete ${escapeHtml(item.name)}" style="color:var(--error)">${icon('trash', 16)}</button>
            </div>
          </td>
        </tr>`;
    })
    .join('');
}

async function onTableClick(event) {
  const toggle = event.target.closest('[data-toggle]');
  const remove = event.target.closest('[data-delete]');

  if (toggle) {
    const item = items.find((entry) => entry.id === toggle.dataset.toggle);
    if (!item) return;

    toggle.disabled = true;
    const next = !item.is_available;

    const { error } = await supabase.from('menu_items').update({ is_available: next }).eq('id', item.id);

    if (error) {
      console.error('[admin-menu]', error);
      toggle.disabled = false;
      toast(error.message, 'error', 'Could not update availability');
      return;
    }

    item.is_available = next;
    render();
    toast(`${item.name} is now ${next ? 'available' : 'paused'}`, 'success');
    return;
  }

  if (remove) {
    const item = items.find((entry) => entry.id === remove.dataset.delete);
    if (!item) return;

    const confirmed = await confirmDialog({
      title: `Delete “${item.name}”?`,
      message: 'This removes the dish from the menu permanently. Past orders keep their recorded item names and prices.',
      confirmText: 'Delete item',
      danger: true
    });
    if (!confirmed) return;

    remove.disabled = true;
    const { error } = await supabase.from('menu_items').delete().eq('id', item.id);

    if (error) {
      console.error('[admin-menu]', error);
      remove.disabled = false;
      toast(error.message, 'error', 'Could not delete item');
      return;
    }

    items = items.filter((entry) => entry.id !== item.id);
    buildCategoryOptions();
    render();
    toast(`${item.name} deleted`, 'success');
  }
}