# BrickLink Order Picklists

Mobile-friendly pick lists for BrickLink order fulfillment. Auto-generates interactive HTML pick lists for new paid orders, deploys to a static hosting site, and sends email notifications — all hands-free.

Built for picking LEGO parts from a stockroom with a tablet.

## Features

- **Interactive pick lists** — Cards grouped by drawer/bin location with checkboxes, +/- quantity stepper, and per-item notes
- **"EMPTY DRAWER — GRAB EVERYTHING"** — Automatically detects when a drawer will be completely empty after picking
- **Progress persistence** — Checkboxes, found counts, and notes saved to localStorage (survives browser refreshes)
- **Search & filter** — Find specific items, show only remaining/notes items
- **Export Report** — Generates a professional buyer-facing PDF-ready document showing only items that need attention
- **Double-confirmation reset** — Prevents accidental progress loss
- **Auto-generation** — GitHub Actions checks for new paid orders every 15 minutes
- **Email notifications** — Get notified when a new pick list is ready
- **Landing page** — Index page lists all orders as tappable cards (great for tablet home screen bookmark)

## Quick Start

### Prerequisites

- Node.js 22+
- BrickLink API credentials ([Get them here](https://www.bricklink.com/v2/api/register_consumer.page))

### Installation

```bash
git clone https://github.com/your-username/cle-mb-picklists.git
cd cle-mb-picklists
npm install
```

### Configuration

Copy `.env.example` to `.env` and fill in your credentials:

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

# 3rd most recent paid order
node scripts/reports/order-picklist.js latest 3

# Regenerate the landing page
node scripts/reports/generate-picklist-index.js
```

Output goes to `reports/picklist_order_<number>.html` — open it in any browser.

### Try the Sample

Open `reports/picklist_order_SAMPLE.html` in your browser to see a working demo with fake data.

---

## Hosting on Cloudflare Pages (Free)

Host the pick lists on Cloudflare Pages so you can access them from any device (tablet, phone, etc.).

### Setup

1. Push this repo to GitHub (private repo is fine)
2. Go to [Cloudflare Pages](https://pages.cloudflare.com/) and create a new project
3. Connect your GitHub repo
4. Configure the build:
   - **Framework preset**: None
   - **Build command**: _(leave empty)_
   - **Build output directory**: `reports`
5. Deploy!

Your pick lists will be available at `https://your-project.pages.dev/`

> **Important**: Set the build output directory to `reports` — this serves only the reports folder as the website root. Do NOT leave it empty or set it to `/`, or Cloudflare's SPA fallback will intercept your picklist URLs and always show the index page.

### How It Works

Every push to `main` triggers a Cloudflare Pages deployment. The landing page (`index.html`) lists all picklists, and each `picklist_order_*.html` file is served directly.

---

## Automated Pipeline (GitHub Actions)

The included workflow checks for new paid orders every 15 minutes, generates picklists, and optionally sends email notifications.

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
| `SMTP_USERNAME` | Email login username |
| `SMTP_PASSWORD` | Email login password |
| `REPORT_EMAIL_FROM` | Sender address for notifications |
| `NOTIFICATION_EMAIL` | Where to send pick list notifications |
| `PICKLIST_SITE_URL` | URL of your hosted pick list site |

### How the Automation Works

1. GitHub Actions runs every 15 minutes (configurable in `.github/workflows/new-order-picklist.yml`)
2. Fetches all orders from BrickLink API, filters for `PAID` status matching your store name
3. Skips orders that already have a picklist file
4. Generates new picklists and regenerates the landing page
5. Commits and pushes to GitHub (triggers Cloudflare Pages deploy)
6. Sends an email notification with a link to the pick list site
7. Exit code 78 = no new orders (normal, not an error)

---

## How Pick Lists Work

### Drawer Grouping

Items are grouped by drawer location, pulled from the `remarks` field on each inventory lot. The order items API returns `inventory_id` and `remarks` directly — matching is done by `inventory_id`, not by fuzzy item+color matching.

### Empty Drawer Detection

The script fetches ALL store inventory (PART, MINIFIG, SET, GEAR) and counts lots with qty > 0 per drawer. If a drawer has 0 remaining lots, it will be physically empty after picking — these drawers show "EMPTY DRAWER — GRAB EVERYTHING" so you can pull the whole drawer without counting.

This works because BrickLink decrements inventory at order time — by the time you're picking, the quantities already reflect the sale.

### localStorage Persistence

All picking state (checkboxes, found counts, notes) is saved to the browser's localStorage, keyed per order number. This means:
- State survives browser refreshes and device restarts
- State is device-specific (your tablet and laptop have separate state)
- Clearing browser data will reset your progress

### Export Report

The "Export Report" button generates a standalone HTML document showing only items that need attention (not picked, short, or with notes). It's designed to be saved as PDF and sent to buyers when there are fulfillment issues. The report uses a clean, professional layout with your store branding.

---

## Project Structure

```
cle-mb-picklists/
├── scripts/reports/
│   ├── order-picklist.js              # Main picklist generator
│   └── generate-picklist-index.js     # Landing page generator
├── reports/
│   ├── index.html                     # Landing page (auto-generated)
│   ├── picklist_order_*.html          # Individual order picklists
│   └── picklist_order_SAMPLE.html     # Demo with fake data
├── .github/workflows/
│   └── new-order-picklist.yml         # Auto-generation + email workflow
├── .env.example                       # Credential template
├── .gitignore
├── package.json
└── README.md
```

---

## Tech Stack

- **Node.js 22** — Picklist generator, OAuth 1.0a API client
- **BrickLink API** — Orders, inventory, catalog data
- **Cloudflare Pages** — Free static hosting (auto-deploys from GitHub)
- **GitHub Actions** — Scheduled automation (v5, Node.js 24 compatible)
- **dotenv** — Only npm dependency

---

## License

MIT License — See LICENSE file for details.
