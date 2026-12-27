# ELEN bKash payments
1. Install Node 20.6 or newer, then run: npm install
2. Copy .env.example to .env and fill in the SANDBOX credentials bKash gives you.
3. npm start, then open SITE_URL (exactly that address).

Prices: catalog.json is the only price list the server trusts. Add every product id and its
selling price there. Changes made in the website's admin panel do NOT update it.
Orders: see orders.json (status paid / pending / failed / review). Ship only "paid",
and check it in your bKash merchant account. "review" means the details did not match.
Going live: HTTPS, the live URL and credentials from bKash, TRUST_PROXY=1 behind a proxy,
and a host with a persistent disk. Never share or commit .env.
Confirm the API version and paths against the documents bKash sends with your account.
