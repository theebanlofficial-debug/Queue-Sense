# QueueSense

QueueSense is a complete smart POS and online food-ordering system for a college food court, restaurant or canteen. Customers order as guests, pay through Razorpay (test mode) and follow their bill from **Placed** to **Completed**. Staff manage the live menu, the order queue and verified payment records from a protected admin console.

Built with plain HTML, CSS and ES modules on the front end, Node serverless functions on Vercel, and Supabase for PostgreSQL, Authentication and Storage.

**Customer pages:** Home · Menu · Cart · Checkout · Payment result · Order tracking · My orders

**Admin pages:** Login · Dashboard · Orders · Payments · Menu management · Add food · Edit food

---

## 1. Feature highlights

**Storefront**

- Hero landing page: “Delicious Food, Just a Few Clicks Away.”
- 8 seeded dishes with photos, search, category filter, veg / non-veg filter, availability filter and price sorting.
- Cart with quantity controls, remove, clear, subtotal, GST and total.
- Guest checkout with name and 10-digit Indian mobile validation.
- Razorpay Checkout in test mode; the order is only marked paid after server-side verification.
- Unique bill numbers in the `QS-YYYYMMDD-0001` format.
- Live order tracking by bill number + phone, with a status timeline and 12-second polling.
- “My Orders” history saved in the browser for guest customers.
- Responsive, mobile-first layout with loading states, toasts and friendly errors.

**Admin console**

- Supabase Auth login restricted to profiles with `role = 'admin'`.
- Dashboard: total orders, today’s orders, verified revenue, available items, pending orders, 7-day sales chart, order-status doughnut and recent orders.
- Menu management: search, category/availability filters, one-click availability switch, edit and delete.
- Add / edit food: image upload to Supabase Storage, live customer preview, veg toggle, availability toggle and validation.
- Order queue: search and filters, full bill detail modal, one-click next-status actions, cancellation and realtime updates.
- Payments: verified transaction list, collected totals, filters and CSV export.
- Server-side pricing, payment protection triggers and row-level security throughout.

---

## 2. Technology

| Layer | Choice |
| --- | --- |
| Front end | HTML5, CSS3, vanilla JavaScript ES modules, Razorpay Checkout.js |
| Hosting | Vercel (static files + Node serverless functions in `api/`) |
| Database / Auth / Storage | Supabase (PostgreSQL, Supabase Auth, Storage bucket `food-images`) |
| Payments | Razorpay **test mode** (switch to live keys later) |
| Design | Primary `#2563FF`, hover `#1D4ED8`, ink `#0F172A`, background `#F8FAFC`, success `#16A34A`, error `#DC2626` |

No Google OAuth, machine learning, dataset training or ESP32 code is included.

---

## 3. Folder structure

```
queuesense/
├── admin/
│   ├── add-food.html
│   ├── edit-food.html
│   ├── index.html          # dashboard
│   ├── login.html
│   ├── menu.html
│   ├── orders.html
│   └── payments.html
├── api/
│   ├── _lib/
│   │   ├── env.js
│   │   ├── http.js
│   │   ├── razorpay.js
│   │   └── supabase.js     # service-role client (server only)
│   ├── config.js           # public runtime config
│   ├── order.js            # guest order tracking lookup
│   ├── orders.js           # create order + Razorpay order
│   └── verify-payment.js   # HMAC + Razorpay verification
├── assets/
│   ├── css/styles.css
│   ├── favicon.svg
│   ├── food/               # seeded food photos
│   └── js/
│       ├── admin/          # admin console modules
│       ├── cart.js, cart-page.js, checkout.js, ...
│       └── ui.js, supabase.js, constants.js
├── scripts/
│   ├── check.mjs           # local syntax + link checker
│   └── dev.mjs             # dependency-free local server + API adapter
├── supabase/
│   ├── schema.sql          # tables, RLS, triggers, storage bucket
│   └── seed.sql            # 8 starter dishes
├── index.html, menu.html, cart.html, checkout.html,
│   payment-result.html, track.html, my-orders.html
├── package.json
├── vercel.json
└── .env.example
```

---

## 4. Prerequisites

- Node.js **22 or newer** and npm
- A free [Supabase](https://supabase.com) project
- A [Razorpay](https://razorpay.com) account with **Test Mode** API keys
- A [Vercel](https://vercel.com) account (for deployment)
- The Vercel CLI is optional and only needed for the CLI deployment route

---

## 5. Supabase setup

### 5.1 Create the schema

1. Open your Supabase project → **SQL Editor** → **New query**.
2. Paste the entire contents of [`supabase/schema.sql`](supabase/schema.sql) and run it.
   This creates:
   - `profiles`, `menu_items`, `orders`, `order_items`, `payments`
   - Primary/foreign keys, check constraints and indexes
   - Row-level security policies and the `is_admin()` helper
   - Bill-number sequence and generator
   - Status-transition and payment-protection triggers
   - The public `food-images` storage bucket (5 MB, JPEG/PNG/WebP/AVIF) with admin-only writes
   - Realtime publication for `orders` and `payments`
3. Open **New query** again, paste [`supabase/seed.sql`](supabase/seed.sql) and run it.
   It inserts the eight starter dishes only when `menu_items` is empty.

### 5.2 Create the admin account

There are no admin credentials in this repository — the admin is a real Supabase Auth user.

1. In Supabase go to **Authentication → Users → Add user**.
2. Enter the admin email and a strong password. Enable **Auto Confirm User** (or confirm the email).
3. The `handle_new_user` trigger creates a `profiles` row with `role = 'customer'`.
4. Promote that profile in the SQL Editor:

```sql
update public.profiles
set role = 'admin'
where email = 'admin@your-domain.com';

select id, email, role from public.profiles where email = 'admin@your-domain.com';
```

5. Sign in at `/admin/login.html`. Accounts without the admin role are signed out and redirected with an “No admin access” message.

> Customers do not need accounts. Guest orders are looked up with bill number + phone by a server-side function; the public site never gets direct access to the `orders` table.

### 5.3 Storage check

The SQL creates the bucket automatically. If you prefer to verify manually, open **Storage** and confirm:

- bucket `food-images` is **public**
- file size limit is 5 MB
- MIME types are `image/jpeg`, `image/png`, `image/webp`, `image/avif`

---

## 6. Razorpay setup (test mode)

1. Open the Razorpay Dashboard and switch to **Test Mode**.
2. Go to **Settings → API Keys → Generate Test Key**.
3. Copy the **Key ID** (`rzp_test_…`) and **Key Secret**.
4. Use them only in environment variables (below). The secret is never sent to the browser.
5. Successful payments are captured automatically (`payment_capture: 1`).

Razorpay’s standard test instruments (always check the current Razorpay docs for changes):

- Card: `4111 1111 1111 1111`, any future expiry, any CVV
- UPI success: `success@razorpay`
- A failing test card: `4000 0000 0000 0002`

---

## 7. Environment variables

Copy `.env.example` to `.env.local` for local development:

```bash
cp .env.example .env.local
```

| Variable | Where it is used | Secret? |
| --- | --- | --- |
| `SUPABASE_URL` | Browser config + server | No |
| `SUPABASE_ANON_KEY` | Browser config (RLS protects data) | No |
| `SUPABASE_SERVICE_ROLE_KEY` | Server API only | **Yes — never expose** |
| `RAZORPAY_KEY_ID` | Returned by `/api/config` for Checkout | No |
| `RAZORPAY_KEY_SECRET` | HMAC verification + Razorpay API | **Yes — never expose** |
| `TAX_RATE` | GST rate applied server-side (`0.05` = 5%) | No |

`/api/config` exposes only the Supabase URL, anon key, Razorpay **Key ID**, tax rate and a `paymentsEnabled` flag. The service-role key and Razorpay secret exist only in Vercel function environment variables.

For production, add the same keys in **Vercel → Project → Settings → Environment Variables** for Production, Preview and Development, then redeploy.

---

## 8. Run locally

```bash
npm install
npm run dev
```

The built-in Node server serves the storefront, admin pages, static assets and `/api/*` handlers. It loads `.env.local` automatically and does not require the Vercel CLI, a Vercel login or Windows symlink permissions.

- Storefront: `http://localhost:3000`
- Admin: `http://localhost:3000/admin/login.html`
- API: `http://localhost:3000/api/config`

In Windows PowerShell, use `npm.cmd run dev` if the `npm.ps1` execution-policy message appears. Stop the server with `Ctrl+C`.

> Open the site through the local server, not by double-clicking the HTML files. Browsers block ES modules over `file://`, and the checkout, tracking and admin pages need the `/api/*` handlers.

### Run from Eclipse

This is a Node.js web application, not a Java/Swing/JavaFX application, so Eclipse cannot launch it with a Java main class. The repository includes a generic Eclipse project and an External Tools launch configuration for the existing backend:

1. In Eclipse, choose **File → Import → General → Existing Projects into Workspace** and select the project folder.
2. Choose **File → Import → Run/Debug → Launch Configurations** and select `QueueSense Dev Server.launch`.
3. Run **QueueSense Dev Server** from **Run → External Tools**. The Eclipse Console shows the server output.
4. Open `http://localhost:3000/admin/login.html` in a browser and sign in with an admin account from Supabase Auth.

The launch configuration runs `npm run dev`, which loads `.env.local`, serves the static pages and exposes `/api/config`, `/api/orders`, `/api/order` and `/api/verify-payment`. The admin dashboard itself reads and writes through the authenticated Supabase client and its Realtime channels; there are no separate admin API routes to configure.

Run the static checks any time:

```bash
npm run check
```

This parses every JavaScript module with `node --check`, verifies local HTML links and module imports, rejects duplicate HTML ids, validates JSON files and scans browser code for server-secret names.

### Local environment file

Copy `.env.example` to `.env.local`, add the values from section 7 and restart the server. `.env.local` is ignored by Git and is never served as a static file. To use a different environment file, set `QUEUESENSE_ENV_FILE` before starting the server.

---

## 9. Deploy to Vercel

### Dashboard route

1. Push this folder to a Git repository.
2. In Vercel choose **Add New → Project** and import the repository.
3. Framework preset: **Other**. Build command: leave empty. Output directory: leave empty.
4. Add all six environment variables from section 7 (Production and Preview).
5. Deploy. Vercel serves the HTML/CSS/JS statically and publishes each file in `api/` as a Node function.

### CLI route

```bash
npx vercel link
npx vercel env add SUPABASE_URL
# repeat for each variable, or add them in the dashboard
npx vercel --prod
```

After deploying, open `https://your-domain/api/config` — it should return `configured: true` and `paymentsEnabled: true`. Then update Razorpay’s website/app settings if you later switch to live keys.

---

## 10. How the secure payment flow works

1. The browser sends only **menu item ids and quantities**, customer name and phone to `POST /api/orders`.
2. The server recalculates every price and the tax from the database, rejects missing or sold-out items (`409`) and inserts the order with `payment_status = 'PENDING'`.
3. The server creates a Razorpay order and returns the **Key ID**, Razorpay order id and amount. Razorpay Checkout opens in the browser.
4. On success the browser calls `POST /api/verify-payment` with the Razorpay order id, payment id and signature.
5. The server:
   - verifies the HMAC SHA-256 signature with the Razorpay **secret**
   - loads the order by `razorpay_order_id`
   - fetches the payment from Razorpay and checks its order id, amount (paise) and currency
   - captures it if it is still `authorized`
   - requires the final status to be `captured`
   - updates the order to `PAID`, stores `payment_reference` and writes a `payments` row
6. Only then does the customer see a success result and does the admin see a paid order.
7. A database trigger (`protect_payment_fields`) blocks any authenticated browser session from changing payment, bill or money fields. Only the service-role server can do it.

No card numbers, CVV or other sensitive payment data are stored anywhere in this project.

---

## 11. API reference

| Method | Route | Purpose |
| --- | --- | --- |
| `GET` | `/api/config` | Public Supabase URL/anon key, Razorpay Key ID, tax rate, payments flag |
| `POST` | `/api/orders` | Validate cart, recalculate totals, create order + Razorpay order |
| `POST` | `/api/verify-payment` | Verify signature + Razorpay payment, capture, mark PAID |
| `GET` | `/api/order?bill=…&phone=…` | Guest tracking and payment-result lookup |

All responses are JSON and `Cache-Control: no-store`.

---

## 12. Database summary

| Table | Key columns |
| --- | --- |
| `profiles` | `id` (→ `auth.users`), `name`, `email`, `role` (`customer` / `admin`) |
| `menu_items` | `name`, `description`, `price`, `image_url`, `category`, `is_veg`, `is_available` |
| `orders` | `bill_number`, customer name/phone, `subtotal`, `tax`, `total_amount`, `payment_status`, `order_status`, `payment_reference`, `razorpay_order_id` |
| `order_items` | `order_id`, `menu_item_id`, item name snapshot, price, quantity, subtotal |
| `payments` | `order_id`, `payment_method`, unique `transaction_id`, amount, status |

Order statuses: `PLACED → CONFIRMED → PREPARING → READY → COMPLETED`; cancellation is allowed before completion. A trigger rejects any other transition.

---

## 13. Manual test checklist

**Customer**

- [ ] Home page shows hero copy and six popular dishes from Supabase.
- [ ] Menu search, category chips, veg toggle, availability checkbox and price sorting work.
- [ ] Add several dishes, change quantities, remove one, clear cart.
- [ ] Checkout validates name/phone and blocks ordering when payments are not configured.
- [ ] Complete a Razorpay test payment; the result page shows the bill number and paid status.
- [ ] Order tracking with bill + phone shows the timeline; leave it open for an admin status change and watch it refresh within ~12 seconds.
- [ ] “My Orders” lists orders stored on this device; remove one with confirmation.

**Admin**

- [ ] `/admin/login.html` rejects wrong passwords and non-admin accounts.
- [ ] Dashboard cards, charts and recent orders load; a customer order arrives in realtime.
- [ ] Add a dish with a photo; it appears on the storefront immediately.
- [ ] Edit the dish, replace/remove its photo, and pause availability.
- [ ] In Orders, confirm → prepare → ready → complete a paid order; cancel an unpaid one.
- [ ] Payments page shows the verified transaction and exports a CSV.
- [ ] Sign out clears the session and returns to login.

---

## 14. Troubleshooting

| Symptom | Fix |
| --- | --- |
| “QueueSense API is not reachable” | Run `npm run dev`; do not open HTML files directly. |
| `configured: false` from `/api/config` | Add `SUPABASE_URL` and `SUPABASE_ANON_KEY` to `.env.local` and restart. |
| `paymentsEnabled: false` | Add the service-role key and both Razorpay keys on the server. |
| Admin login says “not an admin” | Promote the profile with the SQL in section 5.2 and retry. |
| Image upload fails | Re-run the storage section of `schema.sql`; check bucket size/type limits and that the user is an admin. |
| Order stays PENDING after paying | The signature or amount check failed. Check the Vercel function logs and Razorpay test keys. |
| Realtime does not update | Confirm `orders`/`payments` were added to the `supabase_realtime` publication. Customer tracking intentionally polls as a fallback. |
| “Invalid order status transition” | Refresh the queue; another tab already advanced or cancelled the order. |

---

## 15. Security notes

- Admin access is Supabase Auth + `profiles.role = 'admin'`; no credentials or role checks rely on client-side hiding.
- Row-level security protects all tables. Customers cannot read orders, change menus or write payments.
- The service-role key is imported only by `api/_lib/supabase.js`; no browser module references it.
- Payment status changes are protected by a database trigger, not just UI logic.
- Prices and taxes are recalculated server-side; the client cannot choose its own price.
- Guest tracking requires both the bill number and the matching phone number.
- The CSV export neutralises spreadsheet formula injection.

---

## 16. Version scope

Included: guest ordering, Razorpay test payments with server verification, live menu management with image upload, order lifecycle, tracking, admin dashboard and payment records.

Deliberately not included in this version: Google OAuth, customer accounts, ML/dataset training, ESP32 hardware, automated refunds (refunds can be issued from the Razorpay dashboard and the payment row updated manually by a service-role SQL session).