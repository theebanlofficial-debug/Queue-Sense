-- ============================================================
--  QueueSense — seed data
--  Run after schema.sql. Inserts the 8 starter menu items once.
-- ============================================================

insert into public.menu_items
  (name, description, price, image_url, category, is_veg, is_available)
select *
from (
  values
    (
      'Margherita Pizza',
      'Hand-stretched crust, slow-cooked tomato sauce, mozzarella and fresh basil.',
      299.00, '/assets/food/pizza.jpg', 'Pizza', true, true
    ),
    (
      'Classic Cheese Burger',
      'Toasted sesame bun, juicy grilled patty, cheddar, lettuce and house sauce.',
      179.00, '/assets/food/burger.jpg', 'Burger', false, true
    ),
    (
      'Chicken Dum Biryani',
      'Fragrant basmati rice layered with marinated chicken, saffron and fried onions.',
      259.00, '/assets/food/chicken-biryani.jpg', 'Biryani', false, true
    ),
    (
      'Veg Dum Biryani',
      'Basmati rice slow-cooked with garden vegetables, whole spices and mint.',
      219.00, '/assets/food/veg-biryani.jpg', 'Biryani', true, true
    ),
    (
      'Grilled Veg Sandwich',
      'Triple-layered toasted sandwich with grilled vegetables and melted cheese.',
      119.00, '/assets/food/sandwich.jpg', 'Sandwich', true, true
    ),
    (
      'Crispy French Fries',
      'Golden potato fries tossed with sea salt and served with tomato ketchup.',
      99.00, '/assets/food/fries.jpg', 'Snacks', true, true
    ),
    (
      'Egg Fried Rice',
      'Wok-tossed rice with egg, spring onion and a hint of soy and pepper.',
      149.00, '/assets/food/fried-rice.jpg', 'Rice & Pasta', false, true
    ),
    (
      'Creamy Tomato Pasta',
      'Penne in a silky tomato-cream sauce finished with parmesan and basil.',
      179.00, '/assets/food/pasta.jpg', 'Rice & Pasta', true, true
    )
) as seed (name, description, price, image_url, category, is_veg, is_available)
where not exists (select 1 from public.menu_items);

-- ============================================================
--  ADMIN BOOTSTRAP
--  1. Supabase Dashboard -> Authentication -> Users -> Add user
--     email: admin@queuesense.com
--     password: choose a strong password, enable "Auto Confirm User"
--  2. Replace the email below with that address and run this block.
--  3. Sign in at /admin/login.html with those credentials.
-- ============================================================
--
-- insert into public.profiles (id, name, email, role)
-- select id, 'QueueSense Admin', email, 'admin'
-- from auth.users
-- where email = 'admin@queuesense.com'
-- on conflict (id) do update set role = 'admin';
--
-- Reference (run in SQL Editor after the insert above):
-- select id, name, email, role from public.profiles;