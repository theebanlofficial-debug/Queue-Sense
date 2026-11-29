-- ============================================================
--  QueueSense — Supabase / PostgreSQL schema
--  Run this whole file once in Supabase -> SQL Editor.
--  Safe to run again on a fresh or partially configured project.
-- ============================================================

create extension if not exists "pgcrypto";

-- ------------------------------------------------------------
--  Helper: updated_at
-- ------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ------------------------------------------------------------
--  profiles
-- ------------------------------------------------------------
create table if not exists public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  name       text not null,
  email      text not null unique,
  role       text not null default 'customer' check (role in ('admin', 'customer')),
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

-- SECURITY DEFINER avoids recursive RLS checks on profiles.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'admin'
  );
$$;

grant execute on function public.is_admin() to anon, authenticated;
grant execute on function public.set_updated_at() to anon, authenticated;

drop policy if exists "Profiles are readable by owner or admin" on public.profiles;
create policy "Profiles are readable by owner or admin"
  on public.profiles for select
  to authenticated
  using (id = auth.uid() or public.is_admin());

drop policy if exists "Admins can update profiles" on public.profiles;
create policy "Admins can update profiles"
  on public.profiles for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- No client-side inserts/deletes on profiles. The trigger below creates them.

-- Create a profile automatically for every new Supabase auth user.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.profiles (id, name, email, role)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data ->> 'name', ''), split_part(new.email, '@', 1)),
    new.email,
    'customer'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ------------------------------------------------------------
--  menu_items
-- ------------------------------------------------------------
create table if not exists public.menu_items (
  id           uuid primary key default gen_random_uuid(),
  name         text not null check (char_length(trim(name)) between 2 and 80),
  description  text not null default '',
  price        numeric(10, 2) not null check (price >= 0 and price <= 100000),
  image_url    text,
  category     text not null default 'Main Course',
  is_veg       boolean not null default false,
  is_available boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

alter table public.menu_items enable row level security;

drop policy if exists "Menu is public" on public.menu_items;
create policy "Menu is public"
  on public.menu_items for select
  to anon, authenticated
  using (true);

drop policy if exists "Admins can insert menu items" on public.menu_items;
create policy "Admins can insert menu items"
  on public.menu_items for insert
  to authenticated
  with check (public.is_admin());

drop policy if exists "Admins can update menu items" on public.menu_items;
create policy "Admins can update menu items"
  on public.menu_items for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "Admins can delete menu items" on public.menu_items;
create policy "Admins can delete menu items"
  on public.menu_items for delete
  to authenticated
  using (public.is_admin());

drop trigger if exists menu_items_set_updated_at on public.menu_items;
create trigger menu_items_set_updated_at
  before update on public.menu_items
  for each row execute function public.set_updated_at();

-- ------------------------------------------------------------
--  Bill numbers:  QS-YYYYMMDD-0001
-- ------------------------------------------------------------
create sequence if not exists public.order_bill_seq start with 1 increment by 1;
grant usage, select on sequence public.order_bill_seq to service_role;

create or replace function public.generate_bill_number()
returns text
language plpgsql
volatile
as $$
declare
  n bigint;
begin
  n := nextval('public.order_bill_seq');
  return 'QS-'
    || to_char(now() at time zone 'Asia/Kolkata', 'YYYYMMDD')
    || '-'
    || lpad(n::text, 4, '0');
end;
$$;

-- ------------------------------------------------------------
--  orders
-- ------------------------------------------------------------
create table if not exists public.orders (
  id                uuid primary key default gen_random_uuid(),
  bill_number       text not null unique default public.generate_bill_number(),
  customer_name     text not null check (char_length(trim(customer_name)) between 2 and 80),
  customer_phone    text not null check (customer_phone ~ '^[6-9][0-9]{9}$'),
  subtotal          numeric(10, 2) not null check (subtotal >= 0),
  tax               numeric(10, 2) not null default 0 check (tax >= 0),
  total_amount      numeric(10, 2) not null check (total_amount >= 0),
  payment_status    text not null default 'PENDING'
                    check (payment_status in ('PENDING', 'PAID', 'FAILED', 'REFUNDED')),
  order_status      text not null default 'PLACED'
                    check (order_status in ('PLACED', 'CONFIRMED', 'PREPARING', 'READY', 'COMPLETED', 'CANCELLED')),
  payment_reference text,
  razorpay_order_id text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

alter table public.orders enable row level security;

-- Customers never read/write orders directly. The tracking API uses the
-- service role and requires both bill number and phone number.

drop policy if exists "Admins can read orders" on public.orders;
create policy "Admins can read orders"
  on public.orders for select
  to authenticated
  using (public.is_admin());

drop policy if exists "Admins can update orders" on public.orders;
create policy "Admins can update orders"
  on public.orders for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop trigger if exists orders_set_updated_at on public.orders;
create trigger orders_set_updated_at
  before update on public.orders
  for each row execute function public.set_updated_at();

-- Only forward transitions (or cancellation) are accepted.
create or replace function public.enforce_order_status_transition()
returns trigger
language plpgsql
as $$
declare
  allowed boolean;
begin
  if new.order_status is distinct from old.order_status then
    allowed := case old.order_status
      when 'PLACED'     then new.order_status in ('CONFIRMED', 'CANCELLED')
      when 'CONFIRMED'  then new.order_status in ('PREPARING', 'CANCELLED')
      when 'PREPARING'  then new.order_status in ('READY', 'CANCELLED')
      when 'READY'      then new.order_status in ('COMPLETED', 'CANCELLED')
      else false
    end;

    if not allowed then
      raise exception 'Invalid order status transition: % -> %', old.order_status, new.order_status;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists orders_enforce_status_transition on public.orders;
create trigger orders_enforce_status_transition
  before update on public.orders
  for each row execute function public.enforce_order_status_transition();

-- Payment and money fields may only be written by the payment server
-- (service role) or by a SQL editor session, never by an admin browser session.
create or replace function public.protect_payment_fields()
returns trigger
language plpgsql
as $$
begin
  if coalesce(auth.role(), 'service_role') <> 'service_role' then
    if new.payment_status is distinct from old.payment_status
       or new.payment_reference is distinct from old.payment_reference
       or new.razorpay_order_id is distinct from old.razorpay_order_id
       or new.subtotal is distinct from old.subtotal
       or new.tax is distinct from old.tax
       or new.total_amount is distinct from old.total_amount
       or new.bill_number is distinct from old.bill_number then
      raise exception 'Payment and billing fields are managed by the QueueSense payment server';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists orders_protect_payment_fields on public.orders;
create trigger orders_protect_payment_fields
  before update on public.orders
  for each row execute function public.protect_payment_fields();

-- ------------------------------------------------------------
--  order_items
-- ------------------------------------------------------------
create table if not exists public.order_items (
  id           uuid primary key default gen_random_uuid(),
  order_id     uuid not null references public.orders (id) on delete cascade,
  menu_item_id uuid references public.menu_items (id) on delete set null,
  item_name    text not null,
  price        numeric(10, 2) not null check (price >= 0),
  quantity     integer not null check (quantity > 0 and quantity <= 99),
  subtotal     numeric(10, 2) not null check (subtotal >= 0)
);

alter table public.order_items enable row level security;

drop policy if exists "Admins can read order items" on public.order_items;
create policy "Admins can read order items"
  on public.order_items for select
  to authenticated
  using (public.is_admin());

-- ------------------------------------------------------------
--  payments
-- ------------------------------------------------------------
create table if not exists public.payments (
  id             uuid primary key default gen_random_uuid(),
  order_id       uuid not null references public.orders (id) on delete cascade,
  payment_method text not null default 'razorpay',
  transaction_id text not null unique,
  amount         numeric(10, 2) not null check (amount >= 0),
  payment_status text not null default 'PAID'
                 check (payment_status in ('PENDING', 'PAID', 'FAILED', 'REFUNDED')),
  created_at     timestamptz not null default now()
);

alter table public.payments enable row level security;

drop policy if exists "Admins can read payments" on public.payments;
create policy "Admins can read payments"
  on public.payments for select
  to authenticated
  using (public.is_admin());

-- ------------------------------------------------------------
--  Indexes
-- ------------------------------------------------------------
create index if not exists idx_menu_items_category on public.menu_items (category);
create index if not exists idx_menu_items_available on public.menu_items (is_available);
create index if not exists idx_orders_created_at on public.orders (created_at desc);
create index if not exists idx_orders_status on public.orders (order_status);
create index if not exists idx_orders_payment_status on public.orders (payment_status);
create index if not exists idx_orders_phone on public.orders (customer_phone);
create unique index if not exists uq_orders_razorpay_order
  on public.orders (razorpay_order_id)
  where razorpay_order_id is not null;
create index if not exists idx_order_items_order on public.order_items (order_id);
create index if not exists idx_order_items_menu on public.order_items (menu_item_id);
create index if not exists idx_payments_order on public.payments (order_id);
create index if not exists idx_payments_created_at on public.payments (created_at desc);

-- ------------------------------------------------------------
--  Grants (RLS still applies to anon/authenticated)
-- ------------------------------------------------------------
grant usage on schema public to anon, authenticated, service_role;
grant select on public.menu_items to anon, authenticated;
grant insert, update, delete on public.menu_items to authenticated;
grant select, update on public.profiles to authenticated;
grant select, update on public.orders to authenticated;
grant select on public.order_items to authenticated;
grant select on public.payments to authenticated;
grant all on public.profiles, public.menu_items, public.orders,
          public.order_items, public.payments to service_role;

-- ------------------------------------------------------------
--  Realtime (admin dashboards subscribe to these tables)
-- ------------------------------------------------------------
do $$
begin
  alter publication supabase_realtime add table public.orders;
exception when duplicate_object then null;
end;
$$;

do $$
begin
  alter publication supabase_realtime add table public.payments;
exception when duplicate_object then null;
end;
$$;

-- ------------------------------------------------------------
--  Storage bucket for food images
-- ------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'food-images',
  'food-images',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp', 'image/avif']
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Food images are publicly readable" on storage.objects;
create policy "Food images are publicly readable"
  on storage.objects for select
  to public
  using (bucket_id = 'food-images');

drop policy if exists "Admins can upload food images" on storage.objects;
create policy "Admins can upload food images"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'food-images' and public.is_admin());

drop policy if exists "Admins can update food images" on storage.objects;
create policy "Admins can update food images"
  on storage.objects for update
  to authenticated
  using (bucket_id = 'food-images' and public.is_admin())
  with check (bucket_id = 'food-images' and public.is_admin());

drop policy if exists "Admins can delete food images" on storage.objects;
create policy "Admins can delete food images"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'food-images' and public.is_admin());