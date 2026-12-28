# Nassim Barber

A demo barbershop. The customer picks a service and a day, sees each barber's free times and sends a request. The owner confirms or refuses, sees the day half hour by half hour, and blocks time for walk-ins or breaks. French, English and Arabic, light and dark, made for phones first.

Live demo: https://nassim-barber.ilyass-bd.workers.dev

![Screens](screenshots/overview.png)

## How booking works

- A request blocks nothing. The time becomes unavailable only when the owner confirms.
- The server refuses to confirm two visits that overlap for the same barber.
- A service can last longer than one slot: "haircut and beard" takes an hour.
- There is no online payment. Requests older than 180 days are deleted.

## Adapt it for a real client

Everything about the shop is in `site.config.json`: name, contacts, address, opening hours, closing day, barbers, services and prices. Colours and fonts are at the top of `src/styles.css`. The logo is `public/logo.svg`.

## Run it

```
npm install
npm test
npm start
```

The owner screen is at `/#/owner`. Locally its password comes from a `.dev.vars` file with `OWNER_KEY=...`, which is never committed.

## Put it online (free, Cloudflare)

```
npx wrangler d1 create nassim-barber
```

Copy the printed id into `wrangler.jsonc`, then:

```
npx wrangler d1 execute nassim-barber --remote --file=schema.sql
npm run deploy
npx wrangler secret put OWNER_KEY
```

## Credits

The shop, barbers and prices are invented. Fonts: Big Shoulders Display, Figtree and Readex Pro (SIL Open Font License).
