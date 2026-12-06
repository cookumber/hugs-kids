# Hugs Kids Club

The Hugs Kids members app: children's clothes, shoes and accessories from the Hugs Kids shop in Addis Ababa, with prices shown only to approved members. Built from the same code as Marda Club.

**No domain needed.** It runs free on Cloudflare (Workers, D1 database, KV storage) plus a Telegram bot, and Cloudflare gives it a free address like `https://hugs-kids.<your-account>.workers.dev`. No credit card needed.

## How it works for customers
1. They open the app's address and tap **Continue with Telegram**.
2. The Hugs Kids bot asks them to share their phone number (Telegram confirms it's their own).
3. You get a message from the bot with **Approve / Approve as VIP / Reject**.
4. Once approved, the app opens by itself and shows prices, sizes and stock. They can tap Share → **Add to Home Screen** to install it like an app.

Competitors can't see your prices or photos without your approval. Each member can use up to 2 phones (a 3rd needs your OK), and anyone opening more than 120 photos in 10 minutes is paused automatically with an alert to you.

## Adding items (from your phone)
Send a photo to the bot with a caption:

    Daisy Twirl Dress | Dresses | 3400 | sizes 2T 3T 4T 4-5 | stock 3 | exclusive

Only the name is needed. The second part is the category (it becomes a filter in the app: Dresses, Tops, Baby, Shoes...). A plain number like `3400` shows as `3,400 Birr`.

- `sizes 2T 3T 4T` lists the sizes you have. Members can filter by size and must pick one when they reserve. Change them later with `/sizes 12 2T 3T`.
- `stock 3` is how many you have (1 if left out).
- `exclusive` marks your own imports with a ★ Exclusive badge and an "Only at Hugs Kids" note.
- `vip` shows it to VIP members only. `now` skips the VIP head start (see below).
- To give an item several photos, select them together in Telegram (an album) and add the caption once.

Other commands: `/list`, `/hide 12`, `/show 12`, `/stock 12 5`, `/sold 12`, `/reservations`, `/pending`, `/vip +2519…`, `/stats`, `/help`.

## Reservations, payment and delivery
Members pick a size, then **Pick up at the shop** or **🛵 Deliver to me**.

- **Payment in full:** fill in `PAY_TELEBIRR` (and/or `PAY_BANKS`) in `wrangler.toml`. Members pay the item, plus delivery if they chose it, and send the transaction number and a screenshot. You check your Telebirr or bank app, then tap **✅ Confirm payment**. With both empty, members reserve without paying first.
- **Pickup:** items are kept until they're collected (`HOLD_DAYS = "0"`, no deadline is ever mentioned). Every `REMIND_DAYS` (3) days at 9 AM the member gets a reminder that their item is waiting, with your hours and the pickup code, and an offer to deliver instead. Tap **Collected** when they pick it up (stock goes down by one).
- **Delivery:** the member taps **Use my location** (or picks their area from a list) and types the address. The fee is `DELIVERY_BASE` + `DELIVERY_PER_KM` × straight-line km from the shop, rounded to 50 Birr: 100 + 30/km, so about 150 Birr nearby, 250 Birr to Civil Service University (5 km), 350 to Kotebe or Summit, up to 15 km (`DELIVERY_MAX_KM`). Your Telegram message shows the address, a map link, the distance, the fee and the phone number to call. Tap **Delivered** when it's done. Each morning the bot lists confirmed deliveries not yet marked delivered.
- Set `SHOP_LAT` / `SHOP_LNG` to the shop's exact spot (in Google Maps, long-press the shop and copy the two numbers). Set `DELIVERY = "off"` to hide delivery.

Members can also mark a reservation as a gift, so someone else picks it up with the name and pickup code.

## VIPs, wishlist and alerts
- New items show to VIPs straight away and to everyone else 24 hours later (`EARLY_HOURS`). Add `| now` to show one to everyone at once.
- Members tap ♡ to save items, or **Notify me when it's back** on a sold-out one.
- Alerts (push notifications) for new arrivals, back in stock and confirmed holds. Android works in Chrome; iPhone needs Add to Home Screen first, and the app shows those steps.
- `/stats` gives you the last 7 days: reservations, new members, most-saved items, low stock.

## One-time setup (about 15 minutes)
1. **Telegram bot:** in Telegram, message **@BotFather**, send `/newbot`, name it (e.g. *Hugs Kids*, username like `HugsKidsBot`). Keep the token it gives you private.
2. **Cloudflare:** create a free account at dash.cloudflare.com.
3. **Database + storage:** in the dashboard create a D1 database named `hugs-kids` and a KV namespace named `hugs-kids-photos`. Copy their IDs into `wrangler.toml` (replace `PASTE-D1-DATABASE-ID-HERE` and `PASTE-KV-NAMESPACE-ID-HERE`).
   Then open the D1 database → Console, paste the contents of `schema-console.sql` (one line), and run it.
4. **Your details:** in `wrangler.toml`, set `BOT_USERNAME` and your Telebirr or bank details. Shop address, phone, hours and location are already filled in.
5. **Deploy:** Workers & Pages → Create → Import a repository → pick `hugs-kids`, leave the root directory empty. Deploy. Cloudflare shows the app's address (`https://hugs-kids.<your-account>.workers.dev`); put it in `CLUB_URL`.
6. **Secrets:** in the worker's Settings → Variables, add `BOT_TOKEN` (from BotFather) and `WEBHOOK_SECRET` (any long random text).
7. **Connect the bot:** open `https://<your-app-address>/setup?key=<WEBHOOK_SECRET>` once. Then message your bot `/whoami`, and add the number it replies with as `ADMIN_CHAT_ID`.

Every change merged into this repository redeploys the app by itself.

## Second manager
The owner (`ADMIN_CHAT_ID`) can add a helper: the helper opens the bot, taps Start and shares their phone number, then the owner sends `/addadmin +2519XXXXXXXX`. `/admins` lists managers, `/removeadmin +2519…` removes one.

## Shop QR code
Print a QR code that opens `https://<your-app-address>/?join=shop`. People who scan it see a "Welcome to Hugs Kids" sign-up screen, and the bot tells you "scanned the shop QR".

## A custom domain later (optional)
Everything works on the free workers.dev address. If you ever want your own name (a `.com` costs roughly $10–15 a year at Cloudflare or Namecheap), add it in the worker's Settings → Domains & Routes. Nothing else changes.

## Local testing
    npm install
    npx wrangler d1 execute hugs-kids --local --file=schema.sql
    npx wrangler dev

`.dev.vars` with `TG_LOG=1` logs bot messages instead of sending them.
