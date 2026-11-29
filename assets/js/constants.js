export const CATEGORIES = ['Pizza', 'Burger', 'Biryani', 'Sandwich', 'Snacks', 'Rice & Pasta'];

export const DEFAULT_TAX_RATE = 0.05;

export const ORDER_STEPS = [
  { key: 'PLACED', label: 'Placed', hint: 'Order received' },
  { key: 'CONFIRMED', label: 'Confirmed', hint: 'Accepted by kitchen' },
  { key: 'PREPARING', label: 'Preparing', hint: 'Cooking your food' },
  { key: 'READY', label: 'Ready', hint: 'Pick it up at counter' },
  { key: 'COMPLETED', label: 'Completed', hint: 'Enjoy your meal' }
];

export const MP = {
  name: 'QueueSense',
  tagline: 'Smart food court ordering',
  address: 'Main Food Court, Campus Block A',
  phone: '+91 90000 00000',
  hours: 'Mon – Sat · 9:00 AM to 9:00 PM',
  currency: 'INR'
};

export const STORAGE_KEYS = {
  cart: 'qs_cart_v1',
  myOrders: 'qs_my_orders_v1',
  lastOrder: 'qs_last_order_v1',
  track: 'qs_track_v1',
  adminProfile: 'qs_admin_profile_v1'
};

/** Categories that have at least one item in the current menu. */
export function categoriesFromMenu(items) {
  const found = new Set(items.map((item) => item.category).filter(Boolean));
  return CATEGORIES.filter((category) => found.has(category)).concat(
    [...found].filter((category) => !CATEGORIES.includes(category)).sort()
  );
}