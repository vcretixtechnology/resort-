# ECR Beach Stays backend

Spring Boot 4 / Java 21 API for the booking website and the admin panel. Supabase provides the
database and email/password login. Razorpay and Resend are optional until their keys are set.

## Connect Supabase

1. Create a Supabase project (region: Mumbai). Under Authentication, keep the Email provider on with
   **Confirm email** off (the owner wants guests signed in at once), and turn off phone, social and anonymous sign-in.
2. Copy `.env.example` to `.env` and fill in the **Session pooler** details from the Connect button, plus `SUPABASE_URL`.
3. Start it: `./mvnw spring-boot:run` (Windows: `.\mvnw.cmd spring-boot:run`).
   The tables are created automatically from `src/main/resources/db/migration`. Do not also paste that file
   into the SQL editor, or the automatic run will fail because the tables already exist.
4. Register on the website with the owner's email, sign in once, then run this in the Supabase SQL editor:

   ```sql
   update ecr.profiles set role = 'OWNER' where email = 'OWNER_EMAIL';
   ```

   The admin panel has no page for staff. The other roles are given with `PUT /api/admin/staff/{id}` (`PeopleController`).

Never edit a migration that has already run (V1 to V6 have); add the next number (`V7__something.sql`) instead.

`data/villas-2026-12-30.sql` holds the seven villas as the owner gave them. It has run on the live database; running it
again changes nothing, and later changes belong in the admin panel. `data/storage-2026-12-30.sql` makes the place for the
gallery files (see below); it has run as well.

## Rules the frontend should know

- All money is in **paise** (Rs 1 = 100). Dates are `yyyy-MM-dd`.
- Register, login and password reset use Supabase Auth directly. Send its access token as `Authorization: Bearer ...`.
- Send every number and true/false field in a request, even when it is 0 or false. A missing one is rejected.
- `nightRates` gives single nights of the week their own price or guest limit (1 = Monday to 7 = Sunday, the evening of
  arrival); an empty field means the same as other nights. `dayPrice`, `dayFrom`, `dayUntil` and `dayGuests` are for visits
  without a night: mode `DAY`, `checkOut` the same as `checkIn`.
- Errors look like `{"status":409,"code":"DATES_UNAVAILABLE","detail":"..."}`. Show `detail`; react to `code`.
- With `API_DOCS_ENABLED=true`, every endpoint is listed at `/swagger-ui.html`. Keep it off in production.

| Area | Path |
|---|---|
| Search, property page, date picker, live price, contact form, queries (`POST /api/public/queries`: name, phone, message) | `/api/public/**` |
| My Bookings, checkout, cancel, voucher, invoice, review | `/api/bookings/**` |
| Profile, notifications, wishlist, enquiries | `/api/me`, `/api/wishlist`, `/api/enquiries` |
| Everything in the admin panel | `/api/admin/**` |

### Checkout

1. `POST /api/public/quote` whenever dates, rooms or guests change.
2. `POST /api/bookings` with `expectedTotal` from the quote and a new random `requestId`. Rooms are held for 15 minutes.
   If the answer gets lost, send the same request again with the same `requestId`: it returns the first booking.
3. `POST /api/bookings/{id}/checkout` returns a Razorpay order; open Razorpay Checkout with it.
4. `POST /api/bookings/{id}/checkout/verify` with Razorpay's three response values. The booking becomes `CONFIRMED`.

## How double bookings are prevented

Each booking or maintenance block writes one `room_occupancy` row per room; a whole-property booking writes one for
every room. A Postgres exclusion constraint refuses two active rows for the same room with overlapping dates. Days count
as two halves: a stay takes the afternoon of arrival to the morning of departure, a day visit takes both halves of its day.
Bookings of one property also wait for each other through a row lock, so the second guest gets a clear
`DATES_UNAVAILABLE` instead of a database error. A repeated request returns the same booking (`requestId`), and repeated
clicks on Pay share one Razorpay order. When too many requests wait at once the answer is `503 BUSY`; the website retries it.
`BookingRaceTest` covers all of this with real parallel requests.

## Razorpay

Add a webhook to `https://ecrbeachstays.in/api/webhooks/razorpay` with the events `payment.authorized`, `payment.captured`,
`payment.failed`, `refund.processed` and `refund.failed`. Put its secret in `RAZORPAY_WEBHOOK_SECRET`. Use test keys first.

Test keys belong in `backend/.env.razorpay-test`, not in `.env`: a paid test booking in the real database would stay in the accounts.
`LocalStack` started with `-Drazorpay.keys=.env.razorpay-test` uses them with a temporary database.

## Message to the owner for each payment

The SMS and WhatsApp switches in the Razorpay dashboard only cover settlements (money sent to the bank), not each payment. So the
backend sends its own message when Razorpay reports a payment, from the webhook, the browser or the background check, once for each
payment. If the service cannot be reached the payment still counts and the message is tried again. There are two ways, each off until
it is set up; they can also run together.

Normal SMS through [Fast2SMS](https://www.fast2sms.com), route "Quick SMS", which needs no registration of the sender in India:

- `SMS_KEY`: the API key (Settings > API Key, with "Quick API Access" switched on). The account needs one recharge of 100 rupees or more.
- `SMS_OWNER`: the Indian numbers that get the SMS, separated by commas.

WhatsApp:

- `WHATSAPP_TOKEN` and `WHATSAPP_PHONE_ID`: from a Meta app with WhatsApp (developers.facebook.com, WhatsApp > API Setup). Use a permanent token of a system user.
- `WHATSAPP_OWNER`: the numbers that get the message, with country code, separated by commas.
- A template named `payment_received`, category Utility, language English, with this text, approved by Meta:

  > Payment received for ECR Beach Stays. Amount: {{1}}. Booking: {{2}}. Guest: {{3}}. Stay: {{4}}. Balance: {{5}}. Open the admin panel to see the booking.

## Photos and videos

Without R2 keys the browser uploads to the public bucket `gallery` in Supabase Storage, with the sign-in of the owner or a
manager; the rules of the bucket check the role. A file may have 50 MB, the limit of the free plan.

With R2 keys the files go to Cloudflare R2 instead. Then add a CORS rule on the bucket allowing `PUT` with the `Content-Type` header
from the website's address.

## Online

The backend runs at Render on the free plan; see [the guide](../cloudflare/README.md). It must not sleep: releasing unpaid holds,
emails and reminders run in the background. The website's Worker looks in on it every ten minutes to keep it awake.

Every address may send 600 requests a minute, 30 of them to the forms that need no sign-in, and bodies up to 1 MB
(`RequestLimits`). A question to the database ends after 30 seconds.

## Tests

`./mvnw test` starts its own temporary Postgres. No Docker or Supabase needed; only Razorpay is faked.

`LocalStack` in `src/test` runs the whole backend the same way, for the browser tests and for trying the website.
See "Tests" in the main README.
