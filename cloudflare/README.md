# The website and the backend online

Both free:

| Part    | Where                                                | Settings                                | New version                                                 |
| ------- | ---------------------------------------------------- | --------------------------------------- | ----------------------------------------------------------- |
| Website | Cloudflare, Worker `ecr-beach-stays`                 | `wrangler.jsonc`                        | by itself after every push to `main`                        |
| Backend | Render, web service `ecr-beach-stays-api`, Frankfurt | `backend/Dockerfile`, dashboard (below) | Manual Deploy > Deploy latest commit, in Render's dashboard |

Visitors only ever talk to the website. Addresses that start with `/api/` are passed on to the backend, so there is no second
address to protect. Without the backend the website still works and asks guests to call or write on WhatsApp.

## Build settings of the website

Root directory `/`, build command `npm run build:cloudflare`, deploy command `npx wrangler@4.177.0 deploy`, watch paths all except
`backend/*`.

`npm run build:cloudflare` cuts the films into pieces of 4 MB. Cloudflare takes files up to 25 MB, and iPhones only play films they
can ask for in parts; `site.js` puts the pieces together again without any loss.

## The backend at Render

Render reads the public repository itself: branch `main`, root directory `backend`, language Docker, region Frankfurt, instance type
Free, health check path `/actuator/health/liveness`. Environment:

- `DB_URL`, `DB_USERNAME`, `DB_PASSWORD`, `SUPABASE_URL`: as in `backend/.env`. Also the `RAZORPAY_` values, and `SMS_` or `WHATSAPP_` for the message to the owner.
- `DB_POOL_SIZE` 5, `FRONTEND_URL` `https://ecrbeachstays.in`, `CORS_ORIGINS` the addresses of the website, separated by commas.
- `SITE_KEY_HASH`: the SHA-256 of the secret `SITE_KEY` of the Worker. With it the backend knows that a request comes
  from the website, refuses everything else, and counts requests for each visitor (`RequestLimits`). To change it, set both again.

A free server has a tenth of a processor and 512 MB, and falls asleep after 15 minutes without a visitor. The Worker looks in on it
every ten minutes (`crons` in `wrangler.jsonc`), so it stays awake; one service day and night fits into the 750 free hours a month.
If it does start again, that takes about a minute, and the website asks guests to try again in a moment.

Check: `/api/public/config` on the website answers with `holdMinutes`.

## The address

`ecrbeachstays.in` is registered at HIOX and uses Cloudflare's name servers (`damien` and `mina.ns.cloudflare.com`). It is a custom
domain of `ecr-beach-stays`; `www` leads there with a redirect rule.

## A new address

Add it as a custom domain of `ecr-beach-stays`, then change `NEXT_PUBLIC_SITE_URL` in `.env.production`, `FRONTEND_URL` and
`CORS_ORIGINS` at Render, and the Site URL and redirect URLs in Supabase (Authentication > URL Configuration).
