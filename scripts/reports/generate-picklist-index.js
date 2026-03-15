/**
 * PICKLIST INDEX PAGE GENERATOR
 * =============================
 * Scans reports/ for picklist HTML files and generates an index page.
 * Run from repo root: node scripts/reports/generate-picklist-index.js
 */

const fs = require('fs');
const path = require('path');

const REPORTS_DIR = 'reports';
const OUTPUT = path.join(REPORTS_DIR, 'index.html');

// Find all picklist files
const files = fs.readdirSync(REPORTS_DIR)
    .filter(f => f.match(/^picklist_order_\d+\.html$/))
    .sort((a, b) => {
        // Sort by order number descending (newest first)
        const na = parseInt(a.match(/\d+/)[0]);
        const nb = parseInt(b.match(/\d+/)[0]);
        return nb - na;
    });

// Extract info from each file by reading the HTML
const picklists = files.map(f => {
    const content = fs.readFileSync(path.join(REPORTS_DIR, f), 'utf8');
    const orderMatch = content.match(/Order #(\d+)/);
    const orderNum = orderMatch ? orderMatch[1] : f.match(/\d+/)[0];

    // Extract buyer name and date from order-info div
    const infoMatch = content.match(/class="order-info">([^<]+)/);
    let buyer = '', date = '', status = '';
    if (infoMatch) {
        const parts = infoMatch[1].split('•').map(s => s.trim());
        buyer = parts[0] || '';
        date = parts[1] || '';
        status = parts[2] || '';
    }

    // Extract stats from top bar
    const lotsMatch = content.match(/class="val">(\d+)<\/span><span class="lbl">Lots/);
    const piecesMatch = content.match(/class="val">(\d+)<\/span><span class="lbl">Pieces/);
    const valueMatch = content.match(/class="val">\$([^<]+)<\/span><span class="lbl">Value/);
    const drawersMatch = content.match(/class="val">(\d+)<\/span><span class="lbl">Drawers/);

    return {
        file: f,
        orderNum,
        buyer,
        date,
        status,
        lots: lotsMatch ? lotsMatch[1] : '?',
        pieces: piecesMatch ? piecesMatch[1] : '?',
        value: valueMatch ? '$' + valueMatch[1] : '?',
        drawers: drawersMatch ? drawersMatch[1] : '?',
    };
});

console.log(`Found ${picklists.length} picklists`);

const now = new Date().toISOString().slice(0, 16).replace('T', ' ');

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, user-scalable=no">
<title>BrickLink Order Pick Lists</title>
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<link rel="icon" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><text y='.9em' font-size='90'>🧱</text></svg>">
<style>
:root {
    --lego-red: #c91a09;
    --lego-yellow: #f5cd2f;
    --lego-blue: #0055bf;
    --lego-green: #237841;
    --lego-orange: #fe8a18;
    --bg: #1a1a2e;
    --card-bg: #fff;
    --text: #1a1a1a;
    --text-muted: #666;
}
* { box-sizing: border-box; margin: 0; padding: 0; -webkit-tap-highlight-color: transparent; }
body { font-family: 'Segoe UI', system-ui, -apple-system, sans-serif; background: var(--bg); color: var(--text); min-height: 100vh; }

.header { background: linear-gradient(135deg, var(--lego-red) 0%, #8b0000 100%); color: white; padding: 1.2rem 1rem; text-align: center; box-shadow: 0 2px 12px rgba(0,0,0,0.3); }
.header h1 { font-size: 1.4rem; font-weight: 900; }
.header .subtitle { font-size: 0.8rem; opacity: 0.8; margin-top: 0.2rem; }

.stats-bar { display: flex; justify-content: center; gap: 1.5rem; padding: 0.8rem; background: #16213e; border-bottom: 1px solid #2a3a5c; }
.stat-box { text-align: center; }
.stat-box .val { font-size: 1.5rem; font-weight: 900; color: var(--lego-yellow); }
.stat-box .lbl { font-size: 0.65rem; text-transform: uppercase; color: #8899bb; letter-spacing: 0.5px; }

.list { padding: 0.6rem; }

.order-card { display: flex; align-items: center; gap: 0.8rem; background: var(--card-bg); border: 2px solid #e0e0e0; border-radius: 12px; padding: 0.8rem 1rem; margin-bottom: 0.5rem; text-decoration: none; color: var(--text); transition: all 0.15s; touch-action: manipulation; }
.order-card:active { transform: scale(0.98); border-color: var(--lego-blue); }

.order-num { font-size: 1.5rem; font-weight: 900; color: var(--lego-blue); min-width: 60px; text-align: center; line-height: 1; }
.order-num .hash { font-size: 0.8rem; font-weight: 600; color: #999; }

.order-details { flex: 1; }
.order-buyer { font-weight: 700; font-size: 0.95rem; }
.order-date { font-size: 0.75rem; color: var(--text-muted); }
.order-meta { display: flex; gap: 0.6rem; margin-top: 0.3rem; flex-wrap: wrap; }
.order-meta .tag { font-size: 0.68rem; font-weight: 700; padding: 2px 8px; border-radius: 4px; }
.tag-lots { background: #e8f0fe; color: var(--lego-blue); }
.tag-pieces { background: #fef3e0; color: var(--lego-orange); }
.tag-value { background: #e8f9ee; color: var(--lego-green); }
.tag-drawers { background: #f3e8fe; color: #7c3aed; }

.order-arrow { font-size: 1.5rem; color: #ccc; font-weight: 300; }

.empty-state { text-align: center; padding: 3rem 1rem; color: #556; }
.empty-state .icon { font-size: 3rem; margin-bottom: 0.5rem; }
.empty-state p { font-size: 0.9rem; }

.footer { text-align: center; padding: 1rem; color: #445; font-size: 0.7rem; }

.refresh-btn { display: block; margin: 0.8rem auto; padding: 0.5rem 1.5rem; background: var(--lego-blue); color: white; border: none; border-radius: 8px; font-size: 0.85rem; font-weight: 700; cursor: pointer; touch-action: manipulation; }
.refresh-btn:active { background: #003d8f; }
</style>
</head>
<body>

<div class="header">
    <h1>Order Pick Lists</h1>
    <div class="subtitle">BrickLink Store — Stockroom</div>
</div>

<div class="stats-bar">
    <div class="stat-box"><div class="val">${picklists.length}</div><div class="lbl">Orders</div></div>
    <div class="stat-box"><div class="val">${picklists.reduce((s, p) => s + parseInt(p.lots) || 0, 0)}</div><div class="lbl">Total Lots</div></div>
    <div class="stat-box"><div class="val">${picklists.reduce((s, p) => s + parseInt(p.pieces) || 0, 0)}</div><div class="lbl">Total Pieces</div></div>
</div>

<div class="list">
${picklists.length === 0 ? `
<div class="empty-state">
    <div class="icon">📦</div>
    <p>No picklists yet!<br>They'll appear here automatically when paid orders come in.</p>
</div>
` : picklists.map(p => `
<a class="order-card" href="picklist_order_${p.orderNum}.html">
    <div class="order-num"><span class="hash">#</span>${p.orderNum}</div>
    <div class="order-details">
        <div class="order-buyer">${p.buyer}</div>
        <div class="order-date">${p.date}</div>
        <div class="order-meta">
            <span class="tag tag-lots">${p.lots} lots</span>
            <span class="tag tag-pieces">${p.pieces} pcs</span>
            <span class="tag tag-value">${p.value}</span>
            <span class="tag tag-drawers">${p.drawers} drawers</span>
        </div>
    </div>
    <div class="order-arrow">›</div>
</a>
`).join('')}
</div>

<button class="refresh-btn" onclick="location.reload()">Refresh</button>

<div class="footer">
    Last updated: ${now} UTC<br>
    Auto-generates every 15 minutes for new paid orders
</div>

</body>
</html>`;

fs.writeFileSync(OUTPUT, html);
console.log(`Index page saved to ${OUTPUT}`);
