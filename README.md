# RJ BRAVO - DJ Song Request Website

A standalone, static, Vercel-ready website for RJ Bravo. No build step, no backend server, no signup. Live sync uses a free public MQTT broker.

## What it does

- Guest home page: a simple notepad style song request form. Name, WhatsApp number, song, and "Ghar mein agla function kab hai?" with Is saal, Agle saal, Abhi nahi. Submit gives a queue number.
- Next Show page: hidden by default, open it with the "Next Show dekho" button or with the URL hash #next-show, or ?page=next-show. Shows date, place and time in rows. Past shows show a "Ho gaya" chip and are not hidden. Default show is 27 Dec 2026, Balesore, 04:12.
- DJ Login: a modal with a PIN input. Enter the PIN and the admin panel opens directly. The PIN is checked by SHA-256 hash, it is not stored in plaintext in code or in this file. Change the PIN in QR + Setting.
- Admin panel: Live Queue (Played, Skip, Delete, counts), Leads (all contacts, Hot Leads filter for Is saal, search, CSV download, WhatsApp button with a ready message), Next Show (add, edit, delete), Bookings (guest booking enquiries, admin list with delete), QR + Settings (event name and date, share link, QR code, social links editor including WhatsApp number or link, WhatsApp message templates).
- Social links: Instagram, Gmail, Facebook and YouTube logos on the guest home page, in full brand colour. Instagram uses its purple to pink to orange gradient, Gmail is multi-colour, Facebook is solid #1877F2 blue, YouTube is solid #FF0000 red. Only non-empty links show. Default links are prefilled for Instagram, Facebook and YouTube, Gmail is blank by default. Change them in admin, QR + Setting, Social Links.
- The pages keep only labels, placeholders inside the boxes, button text, headings and show rows. Extra helper and instruction paragraphs outside the boxes were removed, so the page looks clear and clean.

## QR code

- The QR code is made by the local qrcode-lib.js file, not by a CDN. It works offline, as a local file, in preview.html and on Vercel.
- If the admin has set a share link, the QR uses that link. If the share link is empty or cleared, the QR uses the current page URL, without hash or query, so it is generated automatically and the box is never blank. Saving a new share link re-renders the QR at once.
- If the QR library is somehow missing, the box shows a clear message in Hindi and the share link text is shown below the box, so the DJ can copy it.

## Live Sync

- Guest requests, Next Show updates, bookings and settings sync instantly across devices through the public HiveMQ MQTT broker over secure WebSocket. Broker: wss://broker.hivemq.com:8884/mqtt. No account and no key needed.
- The site loads mqtt.js from https://unpkg.com/mqtt@5.10.3/dist/mqtt.min.js. If the CDN or broker is unreachable, the site still works with localStorage only, and the sync pill shows Offline. When MQTT is connected, the pill shows Live.
- Topic root: rjbravo-djbravo-sidhanta. Subtopics: requests/<requestId>, shows/<showId>, bookings/<bookingId>, settings. All messages are retained, so a newly opened device receives past data. Deletes publish an empty retained message to that topic.
- Privacy note: this uses a public MQTT broker, so data on the topic is not private. Anyone who knows the topic could read it. WhatsApp numbers should be treated as shared with the DJ only in the Muse hosted version. For a private database, Supabase or Firebase would be needed later, with a signup.

## Design

This site matches the Muse Space design exactly.
- White background #ffffff, text #1a1a1a, dim #6b7280, border #e5e7eb, single red accent #e10600, on-accent white, radius 14px, light only.
- Font: Google Fonts Nunito 400, 700 and 800, fallback system-ui, -apple-system, Segoe UI, sans-serif. Nunito is a clean rounded sans with only a very light curve, used for headings, buttons and labels, weights 800 for headings and buttons, 700 for labels.
- Guest page: one centered notepad sheet, max width 576px, spiral binding on the top with 14 loops, ruled lines, red margin rule, RJ BRAVO logo as a faint 0.07 opacity watermark in the background.
- The logo is embedded in index.html as a base64 data URI, black text with red RJ and red lightning bolt, transparent background, so the site works without a separate image file. No white text is used on the white background.
- Mobile friendly. User panel and admin panel both work on phone and laptop.

## Files

- index.html, the single page app
- style.css, all styling
- app.js, all logic
- qrcode-lib.js, the local QR code library (qrcodejs 1.0.0), loaded from the site itself, no CDN needed for QR generation
- preview.html, a single self-contained preview file with the CSS, JS and QR library inlined, logo as a data URI, no local file paths
- vercel.json, static hosting config
- README.md, this file
- assets/logo.png is the local source logo, not pushed to GitHub because the GitHub push tool only accepts text files, the logo is embedded in index.html instead

## How to run locally

```bash
cd rj-bravo-github
python3 -m http.server 8000
```

Then open http://localhost:8000 in a browser. To see the single-file preview, open preview.html in the same folder.

## How to deploy on Vercel

Push this folder to GitHub, import the repo in Vercel, and deploy with the default static settings. No build command and no environment variables are needed. Do not push to GitHub until the owner says so.

## Important note about data storage

This static version stores all data in localStorage as a fallback, on each device. When the MQTT broker is reachable, requests, shows, bookings and settings sync instantly across devices, so a song request made on a guest phone appears on the DJ phone without a page refresh, and a show added in admin appears on the guest Next Show page. If the broker or CDN is unreachable, the site keeps working with localStorage only on that device, and the sync pill shows Offline. The Muse hosted version used a shared database, this static version uses the public MQTT broker instead.

## Admin PIN note

The PIN is checked by SHA-256 hash only. The hash is stored in app.js and in the browser localStorage when the PIN is changed. The PIN itself is never written in code or in this file. It is only a simple lock for the admin panel on that device. It is not real server security. Anyone with access to the browser data could change it.
