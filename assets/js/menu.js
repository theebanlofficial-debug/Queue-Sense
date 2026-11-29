import { mountSite } from './site.js';
import { getSupabase, loadConfig, SetupError } from './supabase.js';
import { renderFoodCards, showFoodSkeletons } from './food-card.js';
import { setupPanelHTML, icon, debounce, escapeHtml } from './ui.js';
import { categoriesFromMenu } from './constants.js';

mountSite();

const state = {
  items: [],
  category: 'All',
  diet: 'all',
  availableOnly: false,
  search: '',
  sort: 'recommended'
};

const els = {
  grid: document.getElementById('menuGrid'),
  chips: document.getElementById('categoryChips'),
  search: document.getElementById('menuSearch'),
  sort: document.getElementById('sortSelect'),
  diet: document.getElementById('dietFilter'),
  available: document.getElementById('availableOnly'),
  count: document.getElementById('resultCount'),
  clear: document.getElementById('clearFilters'),
  error: document.getElementById('menuError')
};

const requestedCategory = new URLSearchParams(window.location.search).get('category');
if (requestedCategory) state.category = requestedCategory;

showFoodSkeletons(els.grid, 8);
loadMenu();

async function loadMenu() {
  els.error.innerHTML = '';
  try {
    await loadConfig();
    const supabase = await getSupabase();
    const { data, error } = await supabase
      .from('menu_items')
      .select('*')
      .order('created_at', { ascending: true });

    if (error) throw error;

    state.items = data || [];

    const categories = ['All', ...categoriesFromMenu(state.items)];
    if (!categories.includes(state.category)) state.category = 'All';

    renderCategoryChips(categories);
    bindControls();
    applyFilters();

    if (requestedCategory) {
      window.history.replaceState({}, '', window.location.pathname);
    }
  } catch (error) {
    els.grid.innerHTML = '';
    els.count.textContent = '';
    if (error instanceof SetupError) {
      els.error.innerHTML = setupPanelHTML({
        title: 'Connect QueueSense to Supabase',
        message: error.message,
        steps: [
          'Create a Supabase project and run <code>supabase/schema.sql</code> followed by <code>supabase/seed.sql</code> in the SQL Editor.',
          'Copy <code>.env.example</code> to <code>.env.local</code> and add your project URL, anon key and service role key.',
          'Start the app with <code>npx vercel dev</code> so the API routes are available.'
        ]
      });
    } else {
      els.error.innerHTML = `
        <div class="alert alert-error">
          ${icon('alert', 18)}
          <div style="flex:1"><strong>Could not load the menu.</strong> ${escapeHtml(error.message || 'Please try again.')}</div>
          <button class="btn btn-sm btn-outline" type="button" id="retryMenu">Retry</button>
        </div>`;
      document.getElementById('retryMenu')?.addEventListener('click', () => {
        showFoodSkeletons(els.grid, 8);
        loadMenu();
      });
    }
  }
}

function renderCategoryChips(categories) {
  els.chips.innerHTML = categories
    .map(
      (category) => `
      <button type="button" class="chip ${state.category === category ? 'active' : ''}" data-category="${escapeHtml(category)}">
        ${escapeHtml(category)}
      </button>`
    )
    .join('');
}

function bindControls() {
  if (bindControls.done) return;
  bindControls.done = true;

  els.chips.addEventListener('click', (event) => {
    const chip = event.target.closest('[data-category]');
    if (!chip) return;
    state.category = chip.dataset.category;
    els.chips.querySelectorAll('.chip').forEach((el) => el.classList.toggle('active', el === chip));
    applyFilters();
  });

  els.search.addEventListener(
    'input',
    debounce((event) => {
      state.search = event.target.value.trim().toLowerCase();
      applyFilters();
    }, 120)
  );

  els.sort.addEventListener('change', (event) => {
    state.sort = event.target.value;
    applyFilters();
  });

  els.diet.addEventListener('click', (event) => {
    const button = event.target.closest('[data-diet]');
    if (!button) return;
    state.diet = button.dataset.diet;
    els.diet.querySelectorAll('button').forEach((el) => el.classList.toggle('active', el === button));
    applyFilters();
  });

  els.available.addEventListener('change', (event) => {
    state.availableOnly = event.target.checked;
    applyFilters();
  });

  els.clear.addEventListener('click', resetFilters);
  els.grid.addEventListener('click', (event) => {
    if (event.target.closest('[data-clear-filters]')) resetFilters();
  });
}

function resetFilters() {
  state.category = 'All';
  state.diet = 'all';
  state.availableOnly = false;
  state.search = '';
  state.sort = 'recommended';

  els.search.value = '';
  els.sort.value = 'recommended';
  els.available.checked = false;
  els.chips.querySelectorAll('.chip').forEach((el) => el.classList.toggle('active', el.dataset.category === 'All'));
  els.diet.querySelectorAll('button').forEach((el) => el.classList.toggle('active', el.dataset.diet === 'all'));
  applyFilters();
}

function applyFilters() {
  const query = state.search;
  let items = state.items.filter((item) => {
    if (state.category !== 'All' && item.category !== state.category) return false;
    if (state.diet === 'veg' && !item.is_veg) return false;
    if (state.diet === 'nonveg' && item.is_veg) return false;
    if (state.availableOnly && !item.is_available) return false;
    if (!query) return true;
    return [item.name, item.description, item.category]
      .filter(Boolean)
      .some((value) => String(value).toLowerCase().includes(query));
  });

  if (state.sort === 'price-asc') items = [...items].sort((a, b) => Number(a.price) - Number(b.price));
  if (state.sort === 'price-desc') items = [...items].sort((a, b) => Number(b.price) - Number(a.price));
  if (state.sort === 'name') items = [...items].sort((a, b) => a.name.localeCompare(b.name));

  const availableCount = items.filter((item) => item.is_available).length;
  els.count.textContent = `${items.length} ${items.length === 1 ? 'dish' : 'dishes'} · ${availableCount} available`;

  if (!items.length) {
    els.grid.innerHTML = `
      <div class="empty-state" style="grid-column:1/-1">
        <div class="empty-icon">${icon('search', 26)}</div>
        <h3>No dishes match your filters</h3>
        <p>Try a different search term or clear the filters to see the full menu.</p>
        <button class="btn btn-primary" type="button" data-clear-filters>Clear all filters</button>
      </div>`;
    return;
  }

  renderFoodCards(els.grid, items);
}