<div align="center">

# 🧱 BrickLink Order Picklists

**Auto-Generate Mobile-Friendly Pick Lists for BrickLink Order Fulfillment**

[![Node.js](https://img.shields.io/badge/Node.js-22+-237841?style=for-the-badge&logo=node.js&logoColor=white)](#quick-start)
[![BrickLink API](https://img.shields.io/badge/BrickLink-API_v1-c91a09?style=for-the-badge)](#how-pick-lists-work)
[![GitHub Actions](https://img.shields.io/badge/Automation-GitHub_Actions-2088FF?style=for-the-badge&logo=github-actions&logoColor=white)](#-automated-pipeline)
[![Cloudflare Pages](https://img.shields.io/badge/Hosting-Cloudflare_Pages-f5cd2f?style=for-the-badge&logo=cloudflare&logoColor=black)](#-hosting-on-cloudflare-pages)

---

*Pick orders from your LEGO stockroom with a tablet. Paid orders automatically generate interactive HTML pick lists — grouped by drawer, with checkboxes, quantity tracking, notes, and a professional export report for buyer communication.*

</div>

---

## How It Works

```
┌──────────────┐     ┌──────────────────┐     ┌─────────────────┐     ┌──────────────┐
│  Customer     │     │  GitHub Actions   │     │  Cloudflare     │     │  Stockroom   │
│  pays on      │────▶│  checks every     │────▶│  Pages deploys  │────▶│  tablet      │
│  BrickLink    │     │  15 minutes       │     │  automatically  │     │  ready!      │
└──────────────┘     └──────────────────┘     └─────────────────┘     └──────────────┘
                            │
                            ▼
                     ┌──────────────────┐
                     │  📧 Email sent   │
                     │  to your inbox   │
                     └──────────────────┘
```

| Step | What Happens |
|:----:|-------------|
| **1** | Customer pays for an order on BrickLink |
| **2** | GitHub Actions detects the new paid order (runs every 15 min) |
| **3** | A standalone HTML pick list is generated via the BrickLink API |
| **4** | Landing page is regenerated, everything committed & pushed |
| **5** | Cloudflare Pages auto-deploys the updated site |
| **6** | Email notification sent to your inbox |
| **7** | Open the tablet, tap the order, start picking! |

---

## ✨ Features

<table>
<tr>
<td width="50%">

### 📋 Picking Interface
- Cards grouped by **drawer/bin location**
- ✅ Checkboxes persist across browser sessions
- **+/−** quantity stepper per item
- 📝 Per-item notes for tracking issues
- 🔍 Search & filter (all / remaining / notes)
- Drawer-level **"check all"** buttons
- Tap card to expand (larger image + details)

</td>
<td width="50%">

### 🚀 Automation & Hosting
- ⏱️ Auto-generates every **15 minutes**
- 📧 **Email notification** when new picklists arrive
- 🌐 **Cloudflare Pages** hosting (free!)
- 📱 Bookmark landing page on tablet home screen
- 🔄 Double-confirmation **reset** (prevents accidents)
- 📄 **Export Report** — buyer-facing PDF-ready document

</td>
</tr>
</table>

### 🟢 Empty Drawer Detection

When a drawer will be **completely empty** after picking (no inventory lots remain), the picklist shows:

```
┌─────────────────────────────────────────────────────┐
│  🟢 EMPTY DRAWER — GRAB EVERYTHING                 │
│  Pull the whole drawer without counting!            │
└─────────────────────────────────────────────────────┘
```

This works because BrickLink decrements inventory at order time — by the time you're picking, the quantities already reflect the sale.

---

## 🚀 Quick Start

### Prerequisites

- **Node.js 22+**
- **BrickLink API credentials** — [Get them here](https://www.bricklink.com/v2/api/register_consumer.page)

### Installation

```bash
git clone https://github.com/your-username/cle-mb-picklists.git
cd cle-mb-picklists
npm install
```

### Configuration

```bash
cp .env.example .env
```

```env
CONSUMER_KEY = 'your_consumer_key'
CONSUMER_SECRET = 'your_consumer_secret'
ACCESS_TOKEN = 'your_access_token'
TOKEN_SECRET = 'your_token_secret'
STORE_NAME = 'YourStoreName'
```

### Generate a Pick List

```bash
# Specific order number
node scripts/reports/order-picklist.js 12345678

# Most recent paid order
node scripts/reports/order-picklist.js latest

# 3rd most recent
node scripts/reports/order-picklist.js latest 3

# Regenerate the landing page
node scripts/reports/generate-picklist-index.js
```

> 💡 **Try the sample**: Open `reports/picklist_order_SAMPLE.html` in your browser to see a working demo with fake data.

---

## 🌐 Hosting on Cloudflare Pages

Host your pick lists for free on Cloudflare Pages — access them from any device.

| Setting | Value |
|---------|-------|
| **Framework preset** | None |
| **Build command** | _(leave empty)_ |
| **Build output directory** | `reports` |

> ⚠️ **Important**: The build output directory **must** be `reports`. This serves only the reports folder as the website root. If left empty, Cloudflare's SPA fallback will intercept your picklist URLs and always show the index page.

### Setup Steps

```
1.  Push this repo to GitHub (private repo works!)
2.  Create a Cloudflare Pages project → connect your repo
3.  Set build output directory to "reports"
4.  Deploy → your site is live at https://your-project.pages.dev/
5.  Bookmark the URL on your stockroom tablet
```

---

## ⚡ Automated Pipeline

The GitHub Actions workflow checks for new paid orders every 15 minutes.

```
  ┌─ Fetch orders from BrickLink API
  │
  ├─ Filter: status === 'PAID' && seller === YOUR_STORE
  │
  ├─ Skip orders that already have a picklist file
  │
  ├─ Generate new picklists + regenerate index
  │
  ├─ Commit & push → triggers Cloudflare deploy
  │
  └─ Send email notification
```

> Exit code **78** = no new orders found. This is normal, not an error.

### Required GitHub Secrets

| Secret | Purpose |
|--------|---------|
| `BRICKLINK_CONSUMER_KEY` | BrickLink API consumer key |
| `BRICKLINK_CONSUMER_SECRET` | BrickLink API consumer secret |
| `BRICKLINK_ACCESS_TOKEN` | BrickLink API access token |
| `BRICKLINK_TOKEN_SECRET` | BrickLink API token secret |
| `BRICKLINK_STORE_NAME` | Your BrickLink seller/store name |
| `SMTP_SERVER` | Email server address |
| `SMTP_PORT` | Email server port |
| `SMTP_USERNAME` | Email login |
| `SMTP_PASSWORD` | Email password |
| `REPORT_EMAIL_FROM` | Sender address for notifications |
| `NOTIFICATION_EMAIL` | Recipient for pick list alerts |
| `PICKLIST_SITE_URL` | URL of your hosted site |

---

## 🔧 How Pick Lists Work

### Drawer Grouping

Items are grouped by **drawer location** from the `remarks` field on each inventory lot. Matching uses `inventory_id` from the order items API — not fuzzy item+color matching.

### localStorage Persistence

| What's Saved | Scope | Durability |
|-------------|-------|-----------|
| Checkboxes | Per order, per device | Survives refreshes & restarts |
| Found counts (+/−) | Per order, per device | Survives refreshes & restarts |
| Notes | Per order, per device | Survives refreshes & restarts |

> Clearing browser data resets progress. State is device-specific (tablet and laptop are independent).

### Export Report

The **Export Report** button generates a professional, buyer-facing document showing only items that need attention:

| Flag | Meaning |
|------|---------|
| 🔴 **NOT FOUND** | Item wasn't in the drawer |
| 🟠 **SHORT** | Found some but not all (e.g., 1 of 3) |
| 📝 **HAS NOTE** | You left a note about this item |

The report is styled with LEGO colors (red/yellow/blue/green), includes part images, and is ready to save as PDF.

---

## 🔄 Cross-Device Sync (Optional)

> **This feature is entirely optional.** Without it, picklists work perfectly using localStorage (per-device, per-browser). Enable sync only if you want picking progress to appear across multiple devices (e.g., stockroom tablet + office laptop).

### How It Works

```
┌──────────────┐                    ┌──────────────┐
│   Tablet     │ ──── push ────▶    │  Cloudflare  │
│  (picking)   │ ◀─── poll ────    │  Workers KV  │
└──────────────┘                    └──────┬───────┘
                                          │
┌──────────────┐                          │
│   Laptop     │ ◀──── poll ──────────────┘
│  (watching)  │ ───── push ──────────────▶
└──────────────┘
```

| What Syncs | How | Conflict Resolution |
|-----------|-----|-------------------|
| Checkboxes | Debounced push (800ms) | Per-card timestamp — latest wins |
| Found counts (+/-) | Debounced push (800ms) | Per-card timestamp — latest wins |
| Notes | Debounced push (2s) | Per-card timestamp — latest wins |
| Reset | Immediate DELETE | Clears all devices |

### Sync Status Indicator

A small dot appears in the top bar next to the progress indicator:

| Dot | Meaning |
|-----|---------|
| 🟢 Green | Connected and synced |
| 🟡 Yellow (pulsing) | Syncing in progress |
| ⚫ Gray | Offline — localStorage only (retries automatically) |

### Setup (One-Time)

**1. Create a KV namespace** in Cloudflare dashboard:
   - Go to **Storage & databases** → **KV** → **Create instance**
   - Name it `PICKLIST_SYNC`

**2. Bind KV to your Pages project:**
   - Go to **Workers & Pages** → your project → **Settings** → **Bindings**
   - Click **Add** → **KV namespace**
   - Variable name: `PICKLIST_KV`
   - KV namespace: select `PICKLIST_SYNC`

**3. Redeploy** your Pages project (push a commit or retry the latest deployment)

That's it! The `_worker.js` file in the `reports/` directory handles the API automatically. The sync client in each picklist will detect the API and the gray dot will turn green.

### Without Sync

If you skip the KV setup, everything still works — the sync dot stays gray and picklists use localStorage as they always have. No errors, no broken functionality. Sync is purely additive.

### Cost

Cloudflare Workers KV free tier is more than enough:

| Resource | Free Tier | Typical Usage |
|----------|-----------|---------------|
| KV reads | 100,000/day | ~17,000/day (1 poll/5s per device) |
| KV writes | 1,000/day | ~100-200/day |
| Storage | 1 GB | < 1 MB (tiny JSON blobs) |

---

## 📁 Repository Structure

```
cle-mb-picklists/
├── scripts/reports/
│   ├── order-picklist.js              # Main picklist generator
│   └── generate-picklist-index.js     # Landing page generator
├── reports/
│   ├── _worker.js                     # Cloudflare Worker (sync API + static asset serving)
│   ├── index.html                     # Landing page (auto-generated)
│   ├── picklist_order_*.html          # Individual order picklists
│   └── picklist_order_SAMPLE.html     # Demo with fake data
├── .github/workflows/
│   └── new-order-picklist.yml         # Automation + email workflow
├── .env.example                       # Credential template
├── package.json
└── README.md
```

---

## Tech Stack

| Component | Technology |
|-----------|-----------|
| **Runtime** | Node.js 22 |
| **API** | BrickLink REST API (OAuth 1.0a) |
| **Hosting** | Cloudflare Pages (free, auto-deploys from GitHub) |
| **Sync (optional)** | Cloudflare Workers KV (free tier) |
| **Automation** | GitHub Actions v5 (Node.js 24 compatible) |
| **Dependencies** | `dotenv` (that's it!) |

---

<div align="center">

**Built for picking LEGO bricks from the stockroom, one drawer at a time.**

*MIT License*

</div>
