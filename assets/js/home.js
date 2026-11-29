import { mountSite } from './site.js';
import { getSupabase, loadConfig, SetupError } from './supabase.js';
import { renderFoodCards, showFoodSkeletons } from './food-card.js';
import { setupPanelHTML, icon } from './ui.js';

mountSite();

const grid = document.getElementById('popularGrid');
const errorHost = document.getElementById('homeError');
const countLabel = document.getElementById('popularCount');

showFoodSkeletons(grid, 4);
loadPopular();

async function loadPopular() {
  try {
    await loadConfig();
    const supabase = await getSupabase();
    const { data, error } = await supabase
      .from('menu_items')
      .select('*')
      .eq('is_available', true)
      .order('created_at', { ascending: true })
      .limit(6);

    if (error) throw error;

    if (!data.length) {
      grid.innerHTML = `
        <div class="empty-state" style="grid-column:1/-1">
          <div class="empty-icon">${icon('chef', 26)}</div>
          <h3>The kitchen is setting up</h3>
          <p>No dishes are available right now. Check back in a moment or ask the counter staff.</p>
          <a class="btn btn-primary" href="menu.html">Open menu</a>
        </div>`;
      return;
    }

    renderFoodCards(grid, data);
    if (countLabel) countLabel.textContent = `${data.length} signature dishes, ready to order`;
  } catch (error) {
    grid.innerHTML = '';
    if (error instanceof SetupError) {
      errorHost.innerHTML = setupPanelHTML({
        title: 'Connect QueueSense to Supabase',
        message: error.message,
        steps: [
          'Create a Supabase project and run <code>supabase/schema.sql</code> followed by <code>supabase/seed.sql</code> in the SQL Editor.',
          'Copy <code>.env.example</code> to <code>.env.local</code> and add your project URL, anon key and service role key.',
          'Start the app with <code>npx vercel dev</code> so the API routes are available.'
        ]
      });
    } else {
      errorHost.innerHTML = `
        <div class="alert alert-error" style="margin-bottom:18px">
          ${icon('alert', 18)}
          <div><strong>Could not load the menu.</strong> ${error.message || 'Please try again.'}</div>
        </div>
        <button class="btn btn-outline" type="button" id="retryPopular">${icon('refresh', 15)} Try again</button>`;
      document.getElementById('retryPopular')?.addEventListener('click', () => {
        errorHost.innerHTML = '';
        showFoodSkeletons(grid, 4);
        loadPopular();
      });
    }
  }
}