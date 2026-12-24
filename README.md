# RJ BRAVO - DJ Song Request Website

A standalone, static, Vercel-ready website for RJ Bravo. No build step, no backend, no database.

## What it does

- Guest home page: a simple notepad style song request form. Name, WhatsApp number, song, and "Ghar mein agla function kab hai?" with Is saal, Agle saal, Abhi nahi. Submit gives a queue number.
- Next Show page: hidden by default, open it with the "Next Show dekho" button or with the URL hash #next-show. Shows date, place and time in rows. Past shows show a "Ho gaya" chip and are not hidden.
- DJ Login: 6 digit PIN. Default PIN is 235889. Enter it and the admin panel opens directly. Change the PIN in QR + Settings.
- Admin panel: Live Queue (Played, Skip, Delete, counts), Leads (all contacts, Hot Leads filter for Is saal, search, CSV download, WhatsApp button with a ready message), Next Show (add, edit, delete), Bookings (guest booking enquiries, admin list with delete), QR + Settings (event name and date, share link, QR code, social links editor, WhatsApp message templates).
- Social links: Instagram, Gmail, Facebook and YouTube logos on the guest home page. They are blank by default. Add them in admin, QR + Settings, Social Links.

## Design

- White background everywhere.
- Guest page looks like a notepad, with spiral binding on the top side.
- RJ BRAVO logo is in the header and as a faint watermark in the background, for brand value. The logo is embedded in index.html as a base64 data URI, black text with red RJ and red lightning bolt, transparent background, so the site works without a separate image file. No white text is used on the white background.
- Mobile friendly. User panel and admin panel both work on phone and laptop.

## Files

- index.html, the single page app
- style.css, all styling
- app.js, all logic
- vercel.json, static hosting config
- README.md, this file
- assets/logo.png is the local source logo, not pushed to GitHub because the GitHub push tool only accepts text files, the logo is embedded in index.html instead

## How to run locally

```bash
cd rj-bravo-github
python3 -m http.server 8000
```

Then open http://localhost:8000 in a browser.

## How to deploy on Vercel

Push this folder to GitHub, import the repo in Vercel, and deploy with the default static settings. No build command and no environment variables are needed.

## Important note about data storage

This static version stores all data in localStorage, on each device only. That means a song request made on a guest phone will not automatically appear on a different DJ phone, and a show added on one device will not appear on another device, unless that same device is used. There is no backend database in this version, so it cannot sync between devices. The Muse hosted version used a shared database, this static version does not. For live sync across phones, a backend database would be needed, and that is not included here.

## Admin PIN note

The PIN is stored in the browser localStorage and is only a simple lock for the admin panel on that device. It is not real server security. Anyone with access to the browser data could change it.
