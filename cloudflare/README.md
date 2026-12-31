# The website on Cloudflare

Two parts, both published by Cloudflare after every push to `main`:

| Part    | Name on Cloudflare    | Settings                 | Plan                                                                                            |
| ------- | --------------------- | ------------------------ | ----------------------------------------------------------------------------------------------- |
| Website | `ecr-beach-stays`     | `wrangler.jsonc`         | Free                                                                                            |
| Backend | `ecr-beach-stays-api` | `backend/wrangler.jsonc` | Workers Paid, 5 dollars a month, plus about 7 to 8 dollars for a small server that never sleeps |

Visitors only ever talk to the website. Addresses that start with `/api/` are passed on to the backend, so there is no second
address to protect. Without the backend the website still works and asks guests to call or write on WhatsApp.

## Build settings in the dashboard

|                | Website                       | Backend                       |
| -------------- | ----------------------------- | ----------------------------- |
| Root directory | `/`                           | `backend`                     |
| Build command  | `npm run build:cloudflare`    |                               |
| Deploy command | `npx wrangler@4.177.0 deploy` | `npx wrangler@4.177.0 deploy` |
| Watch paths    | all except `backend/*`        | `backend/*`                   |

`npm run build:cloudflare` cuts the films into pieces of 4 MB. Cloudflare takes files up to 25 MB, and iPhones only play films they
can ask for in parts; `site.js` puts the pieces together again without any loss.

## Switching the backend on

1. In the Cloudflare dashboard: Workers & Pages > Plans > Workers Paid.
2. On the computer with `backend/.env`, in the folder `backend`: `npx wrangler@4.177.0 login`, then
   `npx wrangler@4.177.0 deploy` (needs Docker; or connect the repository as in the table above).
3. `node ../cloudflare/secrets.mjs` copies the values of `backend/.env` to Cloudflare. It never shows them.
4. In `wrangler.jsonc` add the line `"services": [{ "binding": "API", "service": "ecr-beach-stays-api" }]` and push.
5. Open `/api/public/config` on the website. It answers with `holdMinutes`.

## The address

`ecrbeachstays.in` is registered at HIOX and uses Cloudflare's name servers (`damien` and `mina.ns.cloudflare.com`). It is a custom
domain of `ecr-beach-stays`; `www` leads there with a redirect rule.

## A new address

Add it as a custom domain of `ecr-beach-stays`, then change `NEXT_PUBLIC_SITE_URL` in `.env.production`, `FRONTEND_URL` and
`CORS_ORIGINS` in `backend/wrangler.jsonc`, and the Site URL and redirect URLs in Supabase (Authentication > URL Configuration).
