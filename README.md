# RJ BRAVO - DJ Song Request Website

A standalone, static, Vercel-ready website for RJ Bravo. No build step, no backend server, no signup. Live sync uses a free public MQTT broker.

## What it does

- Guest home page: a simple notepad style song request form. Name, WhatsApp number, song, and "Ghar mein agla function kab hai?" with Is saal, Agle saal, Abhi nahi. Submit gives a queue number.
- Next Show page: hidden by default, open it with the "Next Show dekho" button or with the URL hash #next-show. Shows date, place and time in rows. Past shows show a "Ho gaya" chip and are not hidden.
- DJ Login: 6 digit PIN. Default PIN is 235889. Enter it and the admin panel opens directly. Change the PIN in QR + Settings.
- Admin panel: Live Queue (Played, Skip, Delete, counts), Leads (all contacts, Hot Leads filter for Is saal, search, CSV download, WhatsApp button with a ready message), Next Show (add, edit, delete), Bookings (guest booking enquiries, admin list with delete), QR + Settings (event name and date, share link, QR code, social links editor, WhatsApp message templates).
- Social links: Instagram, Gmail, Facebook and YouTube logos on the guest home page. They are blank by default. Add them in admin, QR + Settings, Social Links.


## Live Sync

- Guest requests, Next Show updates, bookings and settings sync instantly across devices through the public HiveMQ MQTT broker over secure WebSocket. Broker: wss://broker.hivemq.com:8884/mqtt. No account and no key needed.
- The site loads mqtt.js from https://unpkg.com/mqtt@5.10.3/dist/mqtt.min.js. If the CDN or broker is unreachable, the site still works with localStorage only, and the sync pill shows Offline. When MQTT is connected, the pill shows Live.
- Topic root: rjbravo-djbravo-sidhanta. Subtopics: requests/<requestId>, shows/<showId>, bookings/<bookingId>, settings. All messages are retained, so a newly opened device receives past data. Deletes publish an empty retained message to that topic.
- Privacy note: this uses a public MQTT broker, so data on the topic is not private. Anyone who knows the topic could read it. WhatsApp numbers should be treated as shared with the DJ only in the Muse hosted version. For a private database, Supabase or Firebase would be needed later, with a signup.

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

This static version stores all data in localStorage as a fallback, on each device. When the MQTT broker is reachable, requests, shows, bookings and settings sync instantly across devices, so a song request made on a guest phone appears on the DJ phone without a page refresh, and a show added in admin appears on the guest Next Show page. If the broker or CDN is unreachable, the site keeps working with localStorage only on that device, and the sync pill shows Offline. The Muse hosted version used a shared database, this static version uses the public MQTT broker instead.

## Admin PIN note

The PIN is stored in the browser localStorage and is only a simple lock for the admin panel on that device. It is not real server security. Anyone with access to the browser data could change it.
