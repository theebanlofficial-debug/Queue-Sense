import { escapeHtml, icon, money, toast } from './ui.js';
import { addToCart } from './cart.js';

export function foodCardHTML(item, index = 0) {
  const available = item.is_available !== false;
  const name = escapeHtml(item.name);
  const image = item.image_url
    ? `<img src="${escapeHtml(item.image_url)}" alt="${name}" loading="lazy" decoding="async">`
    : '';

  return `
    <article class="food-card ${available ? '' : 'unavailable'}" style="animation-delay:${Math.min(index * 55, 330)}ms">
      <div class="food-media">
        <div class="food-placeholder">${icon('utensils', 30)}</div>
        ${image}
        <span class="diet-mark ${item.is_veg ? '' : 'nonveg'}" role="img" aria-label="${item.is_veg ? 'Vegetarian' : 'Non-vegetarian'}" title="${item.is_veg ? 'Vegetarian' : 'Non-vegetarian'}"></span>
        <span class="status-badge ${available ? '' : 'unavailable'}">${available ? 'Available' : 'Sold out'}</span>
      </div>
      <div class="food-body">
        <span class="food-cat">${escapeHtml(item.category || 'Menu')}</span>
        <h3 class="food-title">${name}</h3>
        <p class="food-desc">${escapeHtml(item.description || 'Freshly prepared at the counter.')}</p>
        <div class="food-foot">
          <span class="price">${money(item.price)}<small>incl. GST</small></span>
          <button class="btn btn-primary add-btn" type="button" data-add-item="${escapeHtml(item.id)}" ${available ? '' : 'disabled aria-disabled="true"'}>
            ${available ? `${icon('plus', 15)} Add` : 'Unavailable'}
          </button>
        </div>
      </div>
    </article>`;
}

export function renderFoodCards(container, items, { emptyMessage = 'No dishes found.' } = {}) {
  if (!container) return;
  container.__foodMap = new Map(items.map((item) => [item.id, item]));

  if (!items.length) {
    container.innerHTML = '';
    return;
  }

  container.innerHTML = items.map((item, index) => foodCardHTML(item, index)).join('');

  if (!container.__bound) {
    container.__bound = true;

    container.addEventListener('click', (event) => {
      const button = event.target.closest('[data-add-item]');
      if (!button) return;
      const item = container.__foodMap?.get(button.dataset.addItem);
      if (!item) return;

      const result = addToCart(item);
      if (result === null) {
        toast('This item is currently unavailable.', 'warning');
        return;
      }

      toast(`${item.name} added to cart`, 'success');
      if (!button.dataset.busy) {
        button.dataset.busy = '1';
        const original = button.innerHTML;
        button.classList.add('added');
        button.innerHTML = `${icon('check', 15)} Added`;
        setTimeout(() => {
          button.classList.remove('added');
          button.innerHTML = original;
          delete button.dataset.busy;
        }, 1200);
      }
    });

    container.addEventListener(
      'error',
      (event) => {
        if (event.target instanceof HTMLImageElement) event.target.remove();
      },
      true
    );
  }
}

export function showFoodSkeletons(container, count = 4) {
  if (!container) return;
  container.innerHTML = Array.from({ length: count })
    .map(
      () => `
      <div class="skeleton-card" aria-hidden="true">
        <div class="skeleton media"></div>
        <div class="body">
          <div class="skeleton" style="width:38%;height:9px"></div>
          <div class="skeleton" style="width:70%;height:15px"></div>
          <div class="skeleton" style="width:100%;height:9px"></div>
          <div class="skeleton" style="width:52%;height:9px"></div>
        </div>
      </div>`
    )
    .join('');
}