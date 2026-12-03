<div align="center">

# 🎬 TeravidsPlay
> Ultra-fast, ad-free cinema video player & 24/7 Telegram channel bot.

[![Live Player](https://img.shields.io/badge/Live%20Player-teravidsplayer.vercel.app-0088cc?style=flat-square&logo=vercel)](https://teravidsplayer.vercel.app)
[![Telegram](https://img.shields.io/badge/Channel-@teravidsplayer-229ED9?style=flat-square&logo=telegram)](https://t.me/teravidsplayer)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=flat-square)](LICENSE)

<br/>

[![Buy Me A Coffee](https://img.buymeacoffee.com/button-api/?text=Buy%20me%20a%20coffee&emoji=☕&slug=kumawat007&button_colour=FFDD00&font_colour=000000&font_family=Cookie&outline_colour=000000&coffee_colour=ffffff)](https://buymeacoffee.com/kumawat007)

</div>

---

### ✨ Features
- 🚀 **Telegram Mini App Player:** Full HD 1080p, zero ads, stream-only privacy, 4X turbo speed & 300% audio boost.
- 🌐 **Multi-Platform Link Streaming:** Supports **TeraBox** (videos & folders), **Pixeldrain** (`/u/` files & `/l/` albums), **ImgBasket** (up to 20 GB videos & pages), **Qu.ax**, **Catbox.moe** (files & `/c/` albums), **Litterbox**, **Uguu.se**, and direct `.mp4` / `.m3u8` URLs.
- 🤖 **24/7 Channel Bot:** Auto-extracts real video names, sizes, thumbnails & video frames with verified `@teravidsplayer` Mini App lock.
- ⚡ **Edge Proxy & Verifier:** Cloudflare Worker handles HTTP 206 byte-ranges, HLS playlists, ISP-block bypass & cryptographic Telegram `initData` verification.

---

### 🚀 Quick Deploy

- **Web Player:** Deploy `player/` to [Vercel](https://vercel.com) (`cd player && vercel --prod`).
- **Edge Proxy:** Deploy `worker/worker.js` to [Cloudflare Workers](https://dash.cloudflare.com) (set `BOT_TOKEN` secret + `TARGET_CHANNEL_ID=@teravidsplayer`).
- **Telegram Bot:** Deploy `bot/` to [Render.com](https://render.com) (Web Service: `python bot.py`).

---

### ⚙️ Config (`bot/.env`)
`BOT_TOKEN=...` • `TARGET_CHANNEL_ID=@teravidsplayer` • `BOT_USERNAME=Teravidsplayerbot` • `MINI_APP_NAME=` *(Main Mini App `?startapp=`)* • `PLAYER_URL=https://teravidsplayer.vercel.app` • `WORKER_URL=https://teravidsplay.proxyking.workers.dev`

---

### 📢 Official Community
Official Channel: **[@teravidsplayer](https://t.me/teravidsplayer)** • Mini App Bot: **[@Teravidsplayerbot](https://t.me/Teravidsplayerbot)**
