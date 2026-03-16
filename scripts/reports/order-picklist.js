/**
 * ORDER PICK LIST GENERATOR
 * =========================
 * Generates a mobile-friendly pick list for any BrickLink order.
 *
 * Usage:
 *   node scripts/reports/order-picklist.js <order-number>
 *   node scripts/reports/order-picklist.js latest
 *   node scripts/reports/order-picklist.js latest 3    (3rd most recent)
 *
 * Output: reports/picklist_order_<number>.html
 */

const crypto = require('crypto');
const https = require('https');
const querystring = require('querystring');
const fs = require('fs');

// ─── BrickLink API Auth ────────────────────────────────────────────────────
require('dotenv').config();
function cleanEnv(val) {
    if (!val) return '';
    return val.replace(/^['";]+|['";]+$/g, '').trim();
}
const CONSUMER_KEY = cleanEnv(process.env.CONSUMER_KEY);
const CONSUMER_SECRET = cleanEnv(process.env.CONSUMER_SECRET);
const ACCESS_TOKEN = cleanEnv(process.env.ACCESS_TOKEN);
const TOKEN_SECRET = cleanEnv(process.env.TOKEN_SECRET);

const MY_STORE_NAME = process.env.STORE_NAME || 'YourStoreName';

// ─── OAuth 1.0a ────────────────────────────────────────────────────────────
function percentEncode(str) {
    return encodeURIComponent(str)
        .replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
}
function generateSignature(method, url, params, consumerSecret, tokenSecret) {
    const paramString = Object.keys(params).sort()
        .map(key => `${percentEncode(key)}=${percentEncode(params[key])}`)
        .join('&');
    const signatureBase = `${method.toUpperCase()}&${percentEncode(url)}&${percentEncode(paramString)}`;
    const signingKey = `${percentEncode(consumerSecret)}&${percentEncode(tokenSecret)}`;
    return crypto.createHmac('sha1', signingKey).update(signatureBase).digest('base64');
}

function makeRequest(endpoint, method = 'GET', params = {}) {
    return new Promise((resolve, reject) => {
        const baseUrl = 'https://api.bricklink.com/api/store/v1';
        const fullUrl = baseUrl + endpoint;
        const urlParts = new URL(fullUrl);

        const oauthParams = {
            oauth_consumer_key: CONSUMER_KEY,
            oauth_token: ACCESS_TOKEN,
            oauth_signature_method: 'HMAC-SHA1',
            oauth_timestamp: Math.floor(Date.now() / 1000).toString(),
            oauth_nonce: crypto.randomBytes(16).toString('hex'),
            oauth_version: '1.0'
        };
        const allParams = { ...oauthParams, ...params };
        oauthParams.oauth_signature = generateSignature(
            method,
            `${urlParts.protocol}//${urlParts.host}${urlParts.pathname}`,
            allParams, CONSUMER_SECRET, TOKEN_SECRET
        );

        const authHeader = 'OAuth ' + Object.keys(oauthParams).sort()
            .map(key => `${percentEncode(key)}="${percentEncode(oauthParams[key])}"`)
            .join(', ');

        const req = https.request({
            hostname: urlParts.hostname,
            path: urlParts.pathname + (Object.keys(params).length ? '?' + querystring.stringify(params) : ''),
            method,
            headers: { 'Authorization': authHeader, 'Content-Type': 'application/json', 'Accept': 'application/json' }
        }, res => {
            let data = '';
            res.on('data', chunk => { data += chunk; });
            res.on('end', () => {
                try {
                    const json = JSON.parse(data);
                    if (res.statusCode >= 200 && res.statusCode < 300) resolve(json);
                    else reject(new Error(`API ${res.statusCode}: ${JSON.stringify(json)}`));
                } catch (e) { reject(new Error(`Parse error: ${data.slice(0, 200)}`)); }
            });
        });
        req.on('error', reject);
        req.end();
    });
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

// ─── Main ──────────────────────────────────────────────────────────────────
async function main() {
    const arg = process.argv[2];
    if (!arg) {
        console.log('Usage: node scripts/reports/order-picklist.js <order-number>');
        console.log('       node scripts/reports/order-picklist.js latest');
        console.log('       node scripts/reports/order-picklist.js latest 3  (3rd most recent)');
        process.exit(1);
    }

    // ── Resolve order number ──
    let orderNumber;
    let orderData;

    if (arg.toLowerCase() === 'latest') {
        const offset = parseInt(process.argv[3]) || 1;
        console.log(`Fetching recent orders to find ${offset === 1 ? 'the latest' : `#${offset} most recent`}...`);
        const ordersResp = await makeRequest('/orders', 'GET', { direction: 'in' });
        const sales = (ordersResp.data || [])
            .filter(o => o.seller_name === MY_STORE_NAME)
            .sort((a, b) => new Date(b.date_ordered) - new Date(a.date_ordered));

        if (sales.length < offset) {
            console.error(`Only ${sales.length} orders found, can't get #${offset}`);
            process.exit(1);
        }
        orderData = sales[offset - 1];
        orderNumber = orderData.order_id;
        console.log(`Found order #${orderNumber} from ${orderData.buyer_name} (${orderData.date_ordered})`);
    } else {
        orderNumber = parseInt(arg);
        if (isNaN(orderNumber)) {
            console.error(`Invalid order number: ${arg}`);
            process.exit(1);
        }
    }

    // ── Fetch order details ──
    if (!orderData) {
        console.log(`Fetching order #${orderNumber}...`);
        const resp = await makeRequest(`/orders/${orderNumber}`);
        orderData = resp.data;
    }
    const buyerName = orderData.buyer_name || 'Unknown';
    const orderDate = orderData.date_ordered || '';
    const orderStatus = orderData.status || '';
    const orderSubtotal = orderData.disp_cost?.subtotal || orderData.cost?.subtotal || '0';

    console.log(`Order #${orderNumber} — ${buyerName} — ${orderStatus} — $${orderSubtotal}`);

    // ── Fetch order items ──
    // The order items API returns remarks (drawer), inventory_id, and full item info
    console.log('Fetching order items...');
    await sleep(250);
    const itemsResp = await makeRequest(`/orders/${orderNumber}/items`);
    const rawBatches = itemsResp.data || [];
    const orderItems = [];
    for (const batch of rawBatches) {
        for (const item of (Array.isArray(batch) ? batch : [batch])) {
            orderItems.push({
                inventoryId: item.inventory_id,
                itemNo: item.item?.no || '',
                itemType: item.item?.type || 'PART',
                itemName: item.item?.name || item.item?.no || '',
                colorId: item.color_id || 0,
                colorName: item.color_name || `Color ${item.color_id || 0}`,
                qty: item.quantity || 1,
                price: parseFloat(item.unit_price) || 0,
                condition: item.new_or_used || 'U',
                description: item.description || '',
                drawer: (item.remarks || '').toUpperCase().trim() || '—',
            });
        }
    }
    console.log(`${orderItems.length} line items, ${orderItems.reduce((s, i) => s + i.qty, 0)} total pieces`);

    if (orderItems.length === 0) {
        console.error('No items found in this order!');
        process.exit(1);
    }

    // ── Check inventory for grab-all detection + empty drawer detection ──
    // Fetch ALL inventory types (not just what's in the order) so we can check
    // if a drawer has any remaining lots after this order is picked
    const neededTypes = new Set(orderItems.map(i => i.itemType));
    console.log(`Item types in order: ${[...neededTypes].join(', ')}`);

    const invById = {};
    const lotsByDrawer = {}; // remarks -> count of remaining lots
    const allTypes = ['PART', 'MINIFIG', 'SET', 'GEAR'];
    for (const type of allTypes) {
        console.log(`Fetching ${type} inventory...`);
        await sleep(250);
        try {
            const invResp = await makeRequest('/inventories', 'GET', { item_type: type });
            const lots = invResp.data || [];
            for (const lot of lots) {
                invById[lot.inventory_id] = lot;
                // Track how many lots remain in each drawer
                const drawer = (lot.remarks || '').toUpperCase().trim();
                if (drawer && lot.quantity > 0) {
                    lotsByDrawer[drawer] = (lotsByDrawer[drawer] || 0) + 1;
                }
            }
            console.log(`  ${lots.length} ${type} lots`);
        } catch (e) {
            console.warn(`  Warning: couldn't fetch ${type} inventory: ${e.message}`);
        }
    }

    // ── Determine grab-all vs count-needed ──
    // If the inventory lot is gone (404/not found) or has qty 0, it's grab-all
    // If it still exists with qty > 0, buyer took a partial amount
    const pickItems = [];
    let grabAllCount = 0, partialCount = 0;

    for (const oi of orderItems) {
        const invLot = invById[oi.inventoryId];
        let grabAll;
        let invQty;

        if (!invLot || invLot.quantity === 0) {
            // Lot depleted or removed — buyer took everything
            grabAll = true;
            invQty = 0;
            grabAllCount++;
        } else {
            // Lot still has stock — buyer took a portion
            // remaining qty is what's LEFT, so buyer took from (remaining + ordered)
            grabAll = false;
            invQty = invLot.quantity + oi.qty; // original qty before order
            partialCount++;
        }

        pickItems.push({
            ...oi,
            invQty,
            grabAll,
        });
    }

    console.log(`\nMatching: ${grabAllCount} grab-all, ${partialCount} partial`);

    // ── Group by drawer ──
    const drawerMap = {};
    for (const item of pickItems) {
        if (!drawerMap[item.drawer]) drawerMap[item.drawer] = [];
        drawerMap[item.drawer].push(item);
    }
    const drawerKeys = Object.keys(drawerMap).sort((a, b) => {
        if (a === '—') return 1;
        if (b === '—') return -1;
        const na = parseInt(a), nb = parseInt(b);
        if (!isNaN(na) && !isNaN(nb)) return na - nb;
        return a.localeCompare(b, undefined, { numeric: true });
    });
    // A drawer is "empty after pick" if no inventory lots remain with that remarks value
    // This means you can literally grab everything in the physical drawer — nothing stays behind
    const drawerEmpty = {};
    let emptyDrawerCount = 0;
    for (const d of drawerKeys) {
        const remaining = lotsByDrawer[d] || 0;
        drawerEmpty[d] = (remaining === 0 && d !== '—');
        if (drawerEmpty[d]) emptyDrawerCount++;
    }
    console.log(`Empty drawers (grab everything): ${emptyDrawerCount} of ${drawerKeys.length}`);

    // ── Stats ──
    const totalPieces = pickItems.reduce((s, i) => s + i.qty, 0);
    const totalValue = pickItems.reduce((s, i) => s + i.qty * i.price, 0);
    const totalLots = pickItems.length;
    const grabAllPieces = pickItems.filter(i => i.grabAll).reduce((s, i) => s + i.qty, 0);

    // ── Generate HTML ──
    function esc(str) {
        return (str || '').replace(/&#(\d+);/g, (m, n) => String.fromCharCode(n))
            .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
            .replace(/'/g, "'");
    }
    function getImgUrl(itemNo, colorId, itemType) {
        if (itemType === 'MINIFIG') return `https://img.bricklink.com/ItemImage/MN/0/${itemNo}.png`;
        if (itemType === 'GEAR') return `https://img.bricklink.com/ItemImage/GL/${itemNo}.png`;
        if (itemType === 'SET') return `https://img.bricklink.com/ItemImage/SN/0/${itemNo}.png`;
        return `https://img.bricklink.com/ItemImage/PN/${colorId}/${itemNo}.png`;
    }
    function getBLLink(itemNo, itemType) {
        const t = { MINIFIG: 'M', GEAR: 'G', SET: 'S', BOOK: 'B' }[itemType] || 'P';
        return `https://www.bricklink.com/v2/catalog/catalogitem.page?${t}=${itemNo}`;
    }

    // Build drawer sections
    let drawerSectionsHtml = '';
    for (const drawer of drawerKeys) {
        const items = drawerMap[drawer];
        const isEmpty = drawerEmpty[drawer];
        const drawerPieces = items.reduce((s, i) => s + i.qty, 0);

        const drawerClass = isEmpty ? 'drawer-section drawer-all-grab' : 'drawer-section';
        const grabLabel = isEmpty
            ? `<span class="drawer-grab-all-badge">EMPTY DRAWER — GRAB EVERYTHING</span>`
            : '';

        let cardsHtml = '';
        for (const item of items) {
            const name = esc(item.itemName);
            const dispName = name.length > 40 ? name.substring(0, 37) + '...' : name;
            const grabClass = item.grabAll ? 'grab-all' : '';
            const grabBadge = item.grabAll
                ? `<div class="grab-badge">GRAB ALL</div>`
                : `<div class="count-badge">Pick ${item.qty}${item.invQty !== null ? ` of ${item.invQty}` : ''}</div>`;
            const condBadge = item.condition === 'N' ? '<span class="cond-new">NEW</span>' : '';

            cardsHtml += `<div class="pick-card ${grabClass}" data-drawer="${drawer}" data-text="${drawer} ${item.itemNo} ${name} ${item.colorName}" data-need="${item.qty}">
            <label class="card-check"><input type="checkbox" class="pick-check"><span class="checkmark"></span></label>
            <div class="card-qty">${item.qty}</div>
            ${grabBadge}
            <img class="card-img" src="${getImgUrl(item.itemNo, item.colorId, item.itemType)}" loading="lazy" onerror="this.style.display='none'">
            <div class="card-body">
                <a href="${getBLLink(item.itemNo, item.itemType)}" target="_blank" class="card-id">${item.itemNo}</a>
                <div class="card-name" title="${name}">${dispName}</div>
                <div class="card-color"><span class="color-dot" style="background:var(--color-${item.colorId}, #888)"></span>${item.colorName} ${condBadge}</div>
                <div class="card-price">$${(item.qty * item.price).toFixed(2)}</div>
                <div class="card-note-preview" data-note-preview></div>
            </div>
            <div class="found-stepper" data-stepper>
                <button class="found-minus" data-found-minus>-</button>
                <span class="found-display" data-found-display>0/${item.qty}</span>
                <button class="found-plus" data-found-plus>+</button>
            </div>
            <button class="note-btn" data-note-btn data-item-id="${item.itemNo}-${item.colorId}" data-item-label="${item.itemNo} — ${esc(item.itemName).replace(/"/g, '&quot;')}">&#9998;</button>
        </div>\n`;
        }

        drawerSectionsHtml += `
    <div class="${drawerClass}" id="drawer-${drawer}">
        <div class="drawer-header" data-drawer="${drawer}">
            <div class="drawer-title">${isEmpty ? '⭐ ' : ''}Drawer ${drawer}</div>
            <div class="drawer-meta">${items.length} lot${items.length > 1 ? 's' : ''} &bull; ${drawerPieces} pc${drawerPieces > 1 ? 's' : ''} ${grabLabel}</div>
            <label class="drawer-check-all"><input type="checkbox" class="drawer-check-all-input"> All</label>
        </div>
        <div class="card-grid">${cardsHtml}</div>
    </div>\n`;
    }

    const storageKey = `picklist-${orderNumber}`;
    const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, user-scalable=no">
<title>Order #${orderNumber} — Pick List</title>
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
    --border: #e0e0e0;
    --grab-green: #0d7a3e;
    --grab-bg: #e8f9ee;
    --grab-border: #34c759;
    --color-0: #888; --color-1: #f2f3f2; --color-2: #d9bb7a; --color-3: #f2cd37;
    --color-4: #f18f2c; --color-5: #c91a09; --color-6: #00852b; --color-7: #0055bf;
    --color-9: #b9bcc5; --color-11: #212121; --color-16: #f0cf9b; --color-17: #ffa533;
    --color-28: #958a73; --color-34: #009624; --color-36: #d52b1e; --color-42: #5a93db;
    --color-55: #e4cd9e; --color-59: #6c6e68; --color-63: #4c61db; --color-68: #5a4e3c;
    --color-69: #907450; --color-77: #d09168; --color-80: #6e5845; --color-85: #6c6e68;
    --color-86: #a0a5a9; --color-88: #6c3005; --color-89: #1c58a7; --color-90: #439dba;
    --color-95: #a5a9b4; --color-105: #e6a457; --color-110: #1b2a95;
    --color-115: #bad455; --color-120: #d4e496; --color-150: #aa7d55;
    --color-153: #e17f51; --color-155: #d9bb7a; --color-156: #6db4c2;
}
* { box-sizing: border-box; margin: 0; padding: 0; -webkit-tap-highlight-color: transparent; }
body { font-family: 'Segoe UI', system-ui, -apple-system, sans-serif; background: var(--bg); color: var(--text); -webkit-user-select: none; user-select: none; }

/* ── Sticky top bar ── */
.top-bar { background: linear-gradient(135deg, var(--lego-red) 0%, #8b0000 100%); color: white; padding: 0.5rem 0.8rem; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 0.4rem; position: sticky; top: 0; z-index: 100; box-shadow: 0 2px 8px rgba(0,0,0,0.3); }
.top-bar h1 { font-size: 0.95rem; white-space: nowrap; }
.top-bar .order-info { font-size: 0.72rem; opacity: 0.85; }
.top-stats { display: flex; gap: 0.5rem; align-items: center; font-size: 0.72rem; flex-wrap: wrap; }
.stat { display: flex; flex-direction: column; align-items: center; line-height: 1.1; }
.stat .val { font-weight: 800; font-size: 0.95rem; }
.stat .lbl { font-size: 0.58rem; text-transform: uppercase; opacity: 0.75; }
.stat-div { width: 1px; height: 20px; background: rgba(255,255,255,0.2); }
.progress-mini { display: flex; align-items: center; gap: 0.4rem; }
.progress-mini-bar { width: 100px; height: 10px; background: rgba(255,255,255,0.2); border-radius: 5px; overflow: hidden; }
.progress-mini-fill { height: 100%; background: #2ecc71; border-radius: 5px; transition: width 0.4s; }
.progress-mini-text { font-weight: 700; font-size: 0.85rem; }

/* ── Controls bar ── */
.controls { padding: 0.4rem 0.6rem; display: flex; gap: 0.4rem; flex-wrap: wrap; align-items: center; background: #16213e; border-bottom: 1px solid #2a3a5c; position: sticky; top: 52px; z-index: 99; }
.search-input { flex: 1; min-width: 140px; padding: 0.45rem 0.7rem; border: 1px solid #3a4a6c; border-radius: 8px; font-size: 1rem; outline: none; background: #1a2744; color: white; }
.search-input::placeholder { color: #667; }
.search-input:focus { border-color: var(--lego-blue); }
.filter-btn { padding: 0.4rem 0.7rem; border: 1px solid #3a4a6c; border-radius: 8px; background: #1a2744; cursor: pointer; font-size: 0.78rem; font-weight: 600; color: #8899bb; touch-action: manipulation; }
.filter-btn:hover, .filter-btn:active { background: #2a3754; }
.filter-btn.active { background: var(--lego-green); color: white; border-color: var(--lego-green); }
.reset-btn { padding: 0.4rem 0.7rem; border: 1px solid #3a4a6c; border-radius: 8px; background: #1a2744; cursor: pointer; font-size: 0.78rem; font-weight: 600; color: #ff6b6b; touch-action: manipulation; }
.reset-btn:hover, .reset-btn:active { background: #2a1a1a; }

/* ── Legend ── */
.legend { display: flex; gap: 0.8rem; padding: 0.35rem 0.8rem; background: #111827; color: #aab; font-size: 0.7rem; flex-wrap: wrap; align-items: center; border-bottom: 1px solid #2a3a5c; }
.legend-item { display: flex; align-items: center; gap: 0.3rem; }
.legend-swatch { width: 14px; height: 14px; border-radius: 3px; border: 1px solid rgba(255,255,255,0.2); }

/* ── Drawer sections ── */
.drawer-section { margin: 0.4rem 0.5rem; border-radius: 10px; overflow: hidden; border: 2px solid #333; }
.drawer-section.drawer-all-grab { border-color: var(--grab-green); box-shadow: 0 0 12px rgba(52, 199, 89, 0.15); }

.drawer-header { display: flex; align-items: center; gap: 0.6rem; padding: 0.6rem 0.8rem; background: #2a2a4a; color: white; cursor: pointer; user-select: none; flex-wrap: wrap; touch-action: manipulation; min-height: 48px; }
.drawer-all-grab .drawer-header { background: linear-gradient(135deg, #0d5c2e 0%, #0d7a3e 100%); }
.drawer-title { font-weight: 800; font-size: 1rem; }
.drawer-meta { font-size: 0.78rem; opacity: 0.8; flex: 1; }
.drawer-grab-all-badge { background: #34c759; color: #000; padding: 2px 10px; border-radius: 4px; font-weight: 800; font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.5px; }
.drawer-grab-some-badge { background: rgba(52,199,89,0.2); color: #34c759; padding: 2px 8px; border-radius: 4px; font-weight: 700; font-size: 0.7rem; }

.drawer-check-all { display: flex; align-items: center; gap: 0.3rem; font-size: 0.78rem; color: #aab; cursor: pointer; }
.drawer-check-all input { width: 22px; height: 22px; accent-color: var(--lego-green); cursor: pointer; }

/* ── Card grid — tablet optimized ── */
.card-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 5px; padding: 0.4rem; background: #f5f5f5; }

.pick-card { position: relative; background: var(--card-bg); border: 2px solid #e0e0e0; border-radius: 8px; padding: 0.5rem 0.4rem 0.4rem; display: flex; flex-direction: column; align-items: center; text-align: center; transition: all 0.15s; cursor: pointer; min-height: 150px; touch-action: manipulation; }
.pick-card:active { transform: scale(0.97); }
.pick-card.picked { opacity: 0.15; border-color: var(--lego-green); background: #f0fff0; transform: none; }
.pick-card.grab-all { border-color: var(--grab-border); background: var(--grab-bg); }
.pick-card.grab-all:active { border-color: var(--grab-green); }

/* Checkbox — bigger for touch */
.card-check { position: absolute; top: 4px; left: 4px; cursor: pointer; z-index: 2; }
.card-check input { width: 24px; height: 24px; accent-color: var(--lego-green); cursor: pointer; }
.card-check .checkmark { display: none; }

/* Qty badge */
.card-qty { position: absolute; top: 4px; right: 4px; background: var(--lego-red); color: white; font-weight: 900; font-size: 1.1rem; min-width: 30px; height: 30px; border-radius: 15px; display: flex; align-items: center; justify-content: center; padding: 0 8px; z-index: 2; box-shadow: 0 2px 4px rgba(0,0,0,0.2); }
.grab-all .card-qty { background: var(--grab-green); }

.grab-badge { background: var(--grab-green); color: white; font-weight: 800; font-size: 0.68rem; padding: 2px 8px; border-radius: 3px; margin-bottom: 2px; text-transform: uppercase; letter-spacing: 0.5px; }
.count-badge { background: var(--lego-orange); color: white; font-weight: 700; font-size: 0.65rem; padding: 2px 7px; border-radius: 3px; margin-bottom: 2px; }

.card-img { width: 64px; height: 64px; object-fit: contain; margin: 2px 0; }

.card-body { width: 100%; }
.card-id { font-weight: 700; color: var(--lego-blue); text-decoration: none; font-size: 0.8rem; }
.card-name { font-size: 0.66rem; color: var(--text-muted); line-height: 1.2; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; margin: 1px 0; }
.card-color { font-size: 0.7rem; color: var(--text-muted); display: flex; align-items: center; justify-content: center; gap: 4px; }
.color-dot { width: 10px; height: 10px; border-radius: 2px; border: 1px solid rgba(0,0,0,0.15); flex-shrink: 0; }
.card-price { font-size: 0.66rem; color: #999; margin-top: 1px; }
.cond-new { background: var(--lego-blue); color: white; padding: 1px 5px; border-radius: 3px; font-size: 0.6rem; font-weight: 700; }

/* ── Expanded card overlay ── */
.expand-overlay { display: none; position: fixed; top: 0; left: 0; right: 0; bottom: 0; background: rgba(0,0,0,0.7); z-index: 150; align-items: center; justify-content: center; }
.expand-overlay.visible { display: flex; }
.expand-card { background: white; border-radius: 16px; padding: 1.2rem; width: 92%; max-width: 380px; text-align: center; box-shadow: 0 12px 48px rgba(0,0,0,0.4); position: relative; max-height: 90vh; overflow-y: auto; }
.expand-close { position: absolute; top: 8px; right: 12px; font-size: 1.5rem; background: none; border: none; cursor: pointer; color: #999; touch-action: manipulation; width: 36px; height: 36px; display: flex; align-items: center; justify-content: center; }
.expand-qty { position: absolute; top: 10px; left: 14px; background: var(--lego-red); color: white; font-weight: 900; font-size: 1.4rem; min-width: 40px; height: 40px; border-radius: 20px; display: flex; align-items: center; justify-content: center; padding: 0 10px; box-shadow: 0 2px 6px rgba(0,0,0,0.2); }
.expand-card.is-grab .expand-qty { background: var(--grab-green); }
.expand-img { width: 180px; height: 180px; object-fit: contain; margin: 0.8rem auto; display: block; }
.expand-id { font-weight: 800; color: var(--lego-blue); font-size: 1.1rem; text-decoration: none; }
.expand-id:hover { text-decoration: underline; }
.expand-name { font-size: 0.9rem; color: var(--text); margin: 0.3rem 0; line-height: 1.3; }
.expand-color { font-size: 0.85rem; color: var(--text-muted); display: flex; align-items: center; justify-content: center; gap: 6px; margin: 0.2rem 0; }
.expand-color .color-dot { width: 14px; height: 14px; }
.expand-price { font-size: 0.85rem; color: #999; margin: 0.2rem 0; }
.expand-drawer { font-size: 0.8rem; font-weight: 700; color: var(--lego-blue); background: #e8f0fe; padding: 4px 12px; border-radius: 6px; display: inline-block; margin: 0.4rem 0; }
.expand-stepper { display: flex; align-items: center; justify-content: center; gap: 0; margin: 0.8rem auto; border: 2px solid var(--border); border-radius: 12px; overflow: hidden; width: fit-content; }
.expand-stepper button { width: 56px; height: 48px; border: none; background: #f0f0f0; font-size: 1.6rem; font-weight: 900; cursor: pointer; touch-action: manipulation; display: flex; align-items: center; justify-content: center; }
.expand-stepper button:active { background: #ddd; }
.expand-stepper .exp-plus { color: var(--lego-green); }
.expand-stepper .exp-minus { color: var(--lego-red); }
.expand-stepper .exp-display { min-width: 80px; text-align: center; font-weight: 900; font-size: 1.3rem; background: white; line-height: 48px; }
.expand-note-area { margin-top: 0.5rem; }
.expand-note-text { font-size: 0.82rem; color: var(--lego-red); font-weight: 600; padding: 0.3rem; background: #fff5f5; border-radius: 6px; margin-bottom: 0.4rem; }
.expand-note-btn { padding: 0.4rem 1rem; border: 1.5px solid #ccc; border-radius: 8px; background: #f9f9f9; cursor: pointer; font-size: 0.82rem; touch-action: manipulation; }
.expand-note-btn.has-note { background: var(--lego-yellow); border-color: #d4a800; }

/* ── Found stepper ── */
.found-stepper { display: flex; align-items: center; gap: 0; margin-top: 3px; border: 2px solid var(--border); border-radius: 8px; overflow: hidden; width: fit-content; align-self: center; }
.found-minus, .found-plus { width: 36px; height: 32px; border: none; background: #f0f0f0; font-size: 1.2rem; font-weight: 900; cursor: pointer; touch-action: manipulation; color: #333; display: flex; align-items: center; justify-content: center; }
.found-minus:active, .found-plus:active { background: #ddd; }
.found-plus { color: var(--lego-green); }
.found-minus { color: var(--lego-red); }
.found-display { min-width: 50px; text-align: center; font-weight: 800; font-size: 0.82rem; padding: 0 4px; background: white; line-height: 32px; }
.pick-card.found-partial .found-stepper { border-color: var(--lego-orange); }
.pick-card.found-partial .found-display { color: var(--lego-orange); }
.pick-card.picked .found-stepper { border-color: var(--lego-green); }
.pick-card.picked .found-display { color: var(--lego-green); }
.pick-card.found-short .found-stepper { border-color: var(--lego-red); }
.pick-card.found-short .found-display { color: var(--lego-red); }

/* ── Note button & indicator ── */
.note-btn { position: absolute; bottom: 4px; right: 4px; width: 28px; height: 28px; border-radius: 14px; border: 1.5px solid #ccc; background: #f9f9f9; cursor: pointer; font-size: 0.85rem; display: flex; align-items: center; justify-content: center; z-index: 2; touch-action: manipulation; color: #999; }
.note-btn:active { background: #eee; }
.note-btn.has-note { background: var(--lego-yellow); border-color: #d4a800; color: #333; }
.card-note-preview { font-size: 0.6rem; color: var(--lego-red); font-weight: 600; margin-top: 2px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 100%; }

/* ── Note modal ── */
.note-modal-overlay { display: none; position: fixed; top: 0; left: 0; right: 0; bottom: 0; background: rgba(0,0,0,0.6); z-index: 200; align-items: center; justify-content: center; }
.note-modal-overlay.visible { display: flex; }
.note-modal { background: white; border-radius: 12px; padding: 1rem; width: 90%; max-width: 400px; box-shadow: 0 8px 32px rgba(0,0,0,0.3); }
.note-modal h3 { font-size: 0.9rem; margin-bottom: 0.5rem; color: var(--text); }
.note-modal-item { font-size: 0.75rem; color: var(--text-muted); margin-bottom: 0.5rem; }
.note-modal textarea { width: 100%; height: 80px; border: 2px solid var(--border); border-radius: 8px; padding: 0.5rem; font-size: 1rem; font-family: inherit; resize: vertical; outline: none; }
.note-modal textarea:focus { border-color: var(--lego-blue); }
.note-modal-btns { display: flex; gap: 0.5rem; margin-top: 0.6rem; }
.note-modal-btns button { flex: 1; padding: 0.5rem; border-radius: 8px; border: none; font-size: 0.85rem; font-weight: 700; cursor: pointer; touch-action: manipulation; }
.note-save-btn { background: var(--lego-green); color: white; }
.note-save-btn:active { background: #1a5c30; }
.note-cancel-btn { background: #e0e0e0; color: #333; }
.note-delete-btn { background: var(--lego-red); color: white; }

/* ── Export modal ── */
.export-modal-overlay { display: none; position: fixed; top: 0; left: 0; right: 0; bottom: 0; background: rgba(0,0,0,0.6); z-index: 200; align-items: center; justify-content: center; }
.export-modal-overlay.visible { display: flex; }
.export-modal { background: white; border-radius: 12px; padding: 1rem; width: 92%; max-width: 500px; max-height: 80vh; overflow-y: auto; box-shadow: 0 8px 32px rgba(0,0,0,0.3); }
.export-modal h3 { font-size: 1rem; margin-bottom: 0.7rem; }
.export-note-item { border-bottom: 1px solid #eee; padding: 0.5rem 0; }
.export-note-item:last-child { border-bottom: none; }
.export-note-id { font-weight: 700; color: var(--lego-blue); font-size: 0.8rem; }
.export-note-name { font-size: 0.72rem; color: var(--text-muted); }
.export-note-text { font-size: 0.82rem; color: var(--lego-red); font-weight: 600; margin-top: 2px; }
.export-copy-btn { display: block; width: 100%; padding: 0.6rem; margin-top: 0.7rem; border-radius: 8px; border: none; background: var(--lego-blue); color: white; font-size: 0.9rem; font-weight: 700; cursor: pointer; touch-action: manipulation; }
.export-close-btn { display: block; width: 100%; padding: 0.5rem; margin-top: 0.4rem; border-radius: 8px; border: 1px solid #ccc; background: white; color: #333; font-size: 0.85rem; cursor: pointer; touch-action: manipulation; }

.footer { text-align: center; padding: 0.8rem; color: #556; font-size: 0.7rem; }

/* ── Tablet landscape: bigger cards ── */
@media (min-width: 768px) {
    .card-grid { grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 6px; }
    .card-img { width: 80px; height: 80px; }
    .pick-card { min-height: 170px; }
}

/* ── Done overlay for completed orders ── */
.all-done-banner { display: none; background: linear-gradient(135deg, var(--lego-green) 0%, #34c759 100%); color: white; text-align: center; padding: 1.5rem; font-size: 1.4rem; font-weight: 900; }
.all-done-banner.visible { display: block; }

/* ── Sync indicator ── */
.sync-indicator { display: flex; align-items: center; gap: 4px; cursor: pointer; }
.sync-dot { width: 10px; height: 10px; border-radius: 50%; transition: background 0.3s; }
.sync-green { background: #2ecc71; box-shadow: 0 0 4px rgba(46,204,113,0.5); }
.sync-yellow { background: #f5cd2f; animation: sync-pulse 1s infinite; }
.sync-gray { background: #666; }
.sync-red { background: #c91a09; }
@keyframes sync-pulse { 0%,100% { opacity: 1; } 50% { opacity: 0.4; } }

@media print {
    body { background: white; }
    .controls, .card-check, .reset-btn, .drawer-check-all, .legend, .sync-indicator { display: none; }
    .top-bar { position: static; background: var(--lego-red); }
    .drawer-section { break-inside: avoid; border: 1px solid #ccc; margin: 0.3rem; }
    .pick-card { break-inside: avoid; border: 1px solid #ccc; }
    .card-grid { background: white; }
}
</style>
</head>
<body>

<div class="top-bar">
    <div>
        <h1>Order #${orderNumber}</h1>
        <div class="order-info">${buyerName} &bull; ${orderDate.slice(0, 10)} &bull; ${orderStatus}</div>
    </div>
    <div class="top-stats">
        <div class="stat"><span class="val">${totalLots}</span><span class="lbl">Lots</span></div>
        <div class="stat-div"></div>
        <div class="stat"><span class="val">${totalPieces}</span><span class="lbl">Pieces</span></div>
        <div class="stat-div"></div>
        <div class="stat"><span class="val">${drawerKeys.length}</span><span class="lbl">Drawers</span></div>
        <div class="stat-div"></div>
        <div class="stat"><span class="val" style="color:#34c759">${grabAllCount}</span><span class="lbl">Grab All</span></div>
        <div class="stat-div"></div>
        <div class="stat"><span class="val">$${parseFloat(orderSubtotal).toFixed(2)}</span><span class="lbl">Value</span></div>
        <div class="stat-div"></div>
        <div class="progress-mini">
            <div class="progress-mini-bar"><div class="progress-mini-fill" id="progressBar" style="width:0%"></div></div>
            <span class="progress-mini-text" id="progressText">0%</span>
        </div>
        <div class="stat-div"></div>
        <div class="sync-indicator" id="syncIndicator" title="Sync: connecting...">
            <div class="sync-dot sync-gray" id="syncDot"></div>
        </div>
    </div>
</div>

<div class="controls">
    <input type="text" class="search-input" id="searchInput" placeholder="Search parts, drawers, colors...">
    <button class="filter-btn" id="filterGrabAll">Grab-All</button>
    <button class="filter-btn" id="filterPartial">Count</button>
    <button class="filter-btn" id="filterUnchecked">Unpicked</button>
    <button class="filter-btn" id="filterShort">Short</button>
    <button class="filter-btn" id="filterNotes">Has Notes</button>
    <button class="filter-btn" id="exportNotes" style="color:var(--lego-yellow);">Export Notes</button>
    <button class="filter-btn" id="exportReport" style="color:#2ecc71; border-color:#2ecc71;">Export Report</button>
    <button class="reset-btn" id="resetBtn">Reset</button>
</div>

<div class="legend">
    <span style="font-weight:700;">Legend:</span>
    <div class="legend-item"><div class="legend-swatch" style="background:var(--grab-bg); border-color:var(--grab-border);"></div> Grab All</div>
    <div class="legend-item"><div class="legend-swatch" style="background:#fff; border-color:var(--lego-orange);"></div> Count Needed</div>
</div>

<div class="all-done-banner" id="allDoneBanner">All picked! Ready to pack.</div>

<div id="drawerContainer">
${drawerSectionsHtml}
</div>

<!-- Expanded card overlay -->
<div class="expand-overlay" id="expandOverlay">
    <div class="expand-card" id="expandCard">
        <button class="expand-close" id="expandClose">&times;</button>
        <div class="expand-qty" id="expandQty"></div>
        <img class="expand-img" id="expandImg">
        <div class="expand-drawer" id="expandDrawer"></div>
        <div><a class="expand-id" id="expandId" target="_blank"></a></div>
        <div class="expand-name" id="expandName"></div>
        <div class="expand-color" id="expandColor"></div>
        <div class="expand-price" id="expandPrice"></div>
        <div class="expand-stepper">
            <button class="exp-minus" id="expMinus">-</button>
            <span class="exp-display" id="expDisplay">0/1</span>
            <button class="exp-plus" id="expPlus">+</button>
        </div>
        <div class="expand-note-area">
            <div class="expand-note-text" id="expandNoteText" style="display:none"></div>
            <button class="expand-note-btn" id="expandNoteBtn">Add Note</button>
        </div>
    </div>
</div>

<!-- Note modal -->
<div class="note-modal-overlay" id="noteModal">
    <div class="note-modal">
        <h3 id="noteModalTitle">Note</h3>
        <div class="note-modal-item" id="noteModalItem"></div>
        <textarea id="noteModalText" placeholder="e.g. damaged, wrong color, couldn't find..."></textarea>
        <div class="note-modal-btns">
            <button class="note-cancel-btn" id="noteCancel">Cancel</button>
            <button class="note-delete-btn" id="noteDelete">Clear</button>
            <button class="note-save-btn" id="noteSave">Save</button>
        </div>
    </div>
</div>

<!-- Export modal -->
<div class="export-modal-overlay" id="exportModal">
    <div class="export-modal">
        <h3>Notes for Order #${orderNumber}</h3>
        <div id="exportNotesList"></div>
        <button class="export-copy-btn" id="exportCopyBtn">Copy to Clipboard</button>
        <button class="export-close-btn" id="exportCloseBtn">Close</button>
    </div>
</div>

<div class="footer">
    Generated ${new Date().toISOString().slice(0, 10)} &bull; Order #${orderNumber} &bull; ${MY_STORE_NAME}
</div>

<script>
const STORAGE_KEY = '${storageKey}';
const NOTES_KEY = '${storageKey}-notes';

function saveState() {
    const state = {};
    document.querySelectorAll('.pick-card').forEach((card, i) => {
        const cb = card.querySelector('.pick-check');
        const found = parseInt(card.dataset.found || '0');
        if (cb.checked || found > 0) state[i] = { checked: cb.checked, found: found };
    });
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function loadState() {
    try {
        const state = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
        const cards = document.querySelectorAll('.pick-card');
        Object.keys(state).forEach(i => {
            const card = cards[parseInt(i)];
            if (!card) return;
            const val = state[i];
            // Handle old format (just true) and new format ({checked, found})
            if (val === true) {
                const cb = card.querySelector('.pick-check');
                const need = parseInt(card.dataset.need);
                cb.checked = true;
                card.classList.add('picked');
                card.dataset.found = need;
                updateFoundDisplay(card);
            } else if (val && typeof val === 'object') {
                card.dataset.found = val.found || 0;
                updateFoundDisplay(card);
                if (val.checked) {
                    const cb = card.querySelector('.pick-check');
                    cb.checked = true;
                    card.classList.add('picked');
                }
            }
        });
    } catch(e) {}
}

function updateFoundDisplay(card) {
    const need = parseInt(card.dataset.need);
    const found = parseInt(card.dataset.found || '0');
    const display = card.querySelector('[data-found-display]');
    display.textContent = found + '/' + need;

    card.classList.remove('found-partial', 'found-short');
    if (found > 0 && found < need) {
        card.classList.add('found-partial');
    }
}

function setFound(card, val) {
    const need = parseInt(card.dataset.need);
    const found = Math.max(0, Math.min(need, val));
    card.dataset.found = found;
    const cb = card.querySelector('.pick-check');

    if (found === need) {
        cb.checked = true;
        card.classList.add('picked');
    } else {
        cb.checked = false;
        card.classList.remove('picked');
    }
    updateFoundDisplay(card);
    saveState();
    updateProgress();
}

// ── Notes system ──
function getNotes() {
    try { return JSON.parse(localStorage.getItem(NOTES_KEY) || '{}'); } catch(e) { return {}; }
}
function saveNotes(notes) {
    localStorage.setItem(NOTES_KEY, JSON.stringify(notes));
}
function applyNotesToCards() {
    const notes = getNotes();
    document.querySelectorAll('.pick-card').forEach((card, i) => {
        const btn = card.querySelector('[data-note-btn]');
        const preview = card.querySelector('[data-note-preview]');
        const noteText = notes[i] || '';
        if (noteText) {
            btn.classList.add('has-note');
            preview.textContent = noteText;
            card.classList.add('has-note-card');
        } else {
            btn.classList.remove('has-note');
            preview.textContent = '';
            card.classList.remove('has-note-card');
        }
    });
}

// Note modal
let currentNoteCardIndex = null;
const noteModal = document.getElementById('noteModal');
const noteText = document.getElementById('noteModalText');
const noteTitle = document.getElementById('noteModalTitle');
const noteItem = document.getElementById('noteModalItem');

function openNoteModal(cardIndex) {
    const card = document.querySelectorAll('.pick-card')[cardIndex];
    const btn = card.querySelector('[data-note-btn]');
    currentNoteCardIndex = cardIndex;
    noteTitle.textContent = 'Note';
    noteItem.textContent = btn.dataset.itemLabel;
    noteText.value = getNotes()[cardIndex] || '';
    noteModal.classList.add('visible');
    setTimeout(() => noteText.focus(), 100);
}

document.getElementById('noteSave').addEventListener('click', function() {
    if (currentNoteCardIndex === null) return;
    const notes = getNotes();
    const val = noteText.value.trim();
    if (val) notes[currentNoteCardIndex] = val;
    else delete notes[currentNoteCardIndex];
    saveNotes(notes);
    applyNotesToCards();
    noteModal.classList.remove('visible');
    currentNoteCardIndex = null;
});

document.getElementById('noteDelete').addEventListener('click', function() {
    const notes = getNotes();
    delete notes[currentNoteCardIndex];
    saveNotes(notes);
    applyNotesToCards();
    noteModal.classList.remove('visible');
    currentNoteCardIndex = null;
});

document.getElementById('noteCancel').addEventListener('click', function() {
    noteModal.classList.remove('visible');
    currentNoteCardIndex = null;
});

noteModal.addEventListener('click', function(e) {
    if (e.target === noteModal) {
        noteModal.classList.remove('visible');
        currentNoteCardIndex = null;
    }
});

// Attach note buttons
document.querySelectorAll('.pick-card').forEach((card, i) => {
    card.querySelector('[data-note-btn]').addEventListener('click', function(e) {
        e.stopPropagation();
        openNoteModal(i);
    });
});

function updateProgress() {
    const allChecks = document.querySelectorAll('.pick-check');
    const checked = [...allChecks].filter(c => c.checked).length;
    const total = allChecks.length;
    const pct = total > 0 ? Math.round((checked / total) * 100) : 0;
    document.getElementById('progressBar').style.width = pct + '%';
    document.getElementById('progressText').textContent = checked + '/' + total;

    // Update drawer-level checkboxes
    document.querySelectorAll('.drawer-section').forEach(sec => {
        const checks = sec.querySelectorAll('.pick-check');
        const allChecked = checks.length > 0 && [...checks].every(c => c.checked);
        const dcb = sec.querySelector('.drawer-check-all-input');
        if (dcb) dcb.checked = allChecked;
    });

    // All done?
    const banner = document.getElementById('allDoneBanner');
    if (pct === 100 && total > 0) banner.classList.add('visible');
    else banner.classList.remove('visible');
}

// Stepper: +/- buttons
document.querySelectorAll('.pick-card').forEach(card => {
    const need = parseInt(card.dataset.need);
    card.dataset.found = card.dataset.found || '0';

    card.querySelector('[data-found-plus]').addEventListener('click', function(e) {
        e.stopPropagation();
        setFound(card, parseInt(card.dataset.found) + 1);
    });

    card.querySelector('[data-found-minus]').addEventListener('click', function(e) {
        e.stopPropagation();
        setFound(card, parseInt(card.dataset.found) - 1);
    });

    // Tap card body opens expanded view
    card.addEventListener('click', function(e) {
        if (e.target.tagName === 'A' || e.target.closest('[data-stepper]') || e.target.closest('[data-note-btn]') || e.target.closest('.card-check')) return;
        openExpandedCard(card);
    });

    // Checkbox click
    const cb = card.querySelector('.pick-check');
    cb.addEventListener('click', function(e) {
        e.stopPropagation();
        if (this.checked) {
            setFound(card, need);
        } else {
            setFound(card, 0);
        }
    });
});

// Drawer-level check all helper
function toggleDrawer(section, checked) {
    section.querySelectorAll('.pick-card').forEach(card => {
        const need = parseInt(card.dataset.need);
        setFound(card, checked ? need : 0);
    });
}

document.querySelectorAll('.drawer-check-all-input').forEach(dcb => {
    dcb.addEventListener('click', function(e) {
        e.stopPropagation();
        toggleDrawer(this.closest('.drawer-section'), this.checked);
    });
});

// Drawer header click
document.querySelectorAll('.drawer-header').forEach(dh => {
    dh.addEventListener('click', function(e) {
        if (e.target.type === 'checkbox' || e.target.tagName === 'LABEL') return;
        const dcb = this.querySelector('.drawer-check-all-input');
        dcb.checked = !dcb.checked;
        toggleDrawer(this.closest('.drawer-section'), dcb.checked);
    });
});

// ── Expanded card ──
let expandedCard = null;
const expandOverlay = document.getElementById('expandOverlay');
const expandCard = document.getElementById('expandCard');

function openExpandedCard(card) {
    expandedCard = card;
    const need = parseInt(card.dataset.need);
    const found = parseInt(card.dataset.found || '0');
    const img = card.querySelector('.card-img');
    const noteBtn = card.querySelector('[data-note-btn]');
    const notePreview = card.querySelector('[data-note-preview]');
    const isGrab = card.classList.contains('grab-all');

    document.getElementById('expandQty').textContent = need;
    expandCard.classList.toggle('is-grab', isGrab);
    document.getElementById('expandImg').src = img ? img.src : '';
    document.getElementById('expandDrawer').textContent = 'Drawer ' + card.dataset.drawer;

    const idEl = card.querySelector('.card-id');
    const expIdEl = document.getElementById('expandId');
    expIdEl.textContent = idEl.textContent;
    expIdEl.href = idEl.href;

    const nameEl = card.querySelector('.card-name');
    document.getElementById('expandName').textContent = nameEl.title || nameEl.textContent;

    const colorEl = card.querySelector('.card-color');
    document.getElementById('expandColor').innerHTML = colorEl.innerHTML;

    document.getElementById('expandPrice').textContent = card.querySelector('.card-price').textContent;

    document.getElementById('expDisplay').textContent = found + '/' + need;

    // Note state
    const notes = getNotes();
    const cardIndex = [...document.querySelectorAll('.pick-card')].indexOf(card);
    const noteText = notes[cardIndex] || '';
    const expNoteText = document.getElementById('expandNoteText');
    const expNoteBtn = document.getElementById('expandNoteBtn');
    if (noteText) {
        expNoteText.textContent = noteText;
        expNoteText.style.display = '';
        expNoteBtn.textContent = 'Edit Note';
        expNoteBtn.classList.add('has-note');
    } else {
        expNoteText.style.display = 'none';
        expNoteBtn.textContent = 'Add Note';
        expNoteBtn.classList.remove('has-note');
    }

    expandOverlay.classList.add('visible');
}

function closeExpanded() {
    expandOverlay.classList.remove('visible');
    expandedCard = null;
}

function updateExpandedDisplay() {
    if (!expandedCard) return;
    const found = parseInt(expandedCard.dataset.found || '0');
    const need = parseInt(expandedCard.dataset.need);
    document.getElementById('expDisplay').textContent = found + '/' + need;
}

document.getElementById('expandClose').addEventListener('click', closeExpanded);
expandOverlay.addEventListener('click', function(e) {
    if (e.target === expandOverlay) closeExpanded();
});

document.getElementById('expPlus').addEventListener('click', function() {
    if (!expandedCard) return;
    setFound(expandedCard, parseInt(expandedCard.dataset.found) + 1);
    updateExpandedDisplay();
});

document.getElementById('expMinus').addEventListener('click', function() {
    if (!expandedCard) return;
    setFound(expandedCard, parseInt(expandedCard.dataset.found) - 1);
    updateExpandedDisplay();
});

document.getElementById('expandNoteBtn').addEventListener('click', function() {
    if (!expandedCard) return;
    closeExpanded();
    const cardIndex = [...document.querySelectorAll('.pick-card')].indexOf(expandedCard);
    openNoteModal(cardIndex);
});

// Search
document.getElementById('searchInput').addEventListener('input', function() {
    const q = this.value.toLowerCase();
    document.querySelectorAll('.drawer-section').forEach(sec => {
        let hasVisible = false;
        sec.querySelectorAll('.pick-card').forEach(card => {
            const match = !q || (card.dataset.text || '').toLowerCase().includes(q);
            card.style.display = match ? '' : 'none';
            if (match) hasVisible = true;
        });
        sec.style.display = hasVisible ? '' : 'none';
    });
});

// Filter buttons
function setFilter(btn, filterFn) {
    const isActive = btn.classList.contains('active');
    document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
    if (isActive) {
        document.querySelectorAll('.drawer-section, .pick-card').forEach(el => el.style.display = '');
    } else {
        btn.classList.add('active');
        filterFn();
    }
}

document.getElementById('filterGrabAll').addEventListener('click', function() {
    setFilter(this, () => {
        document.querySelectorAll('.drawer-section').forEach(sec => {
            let hasVisible = false;
            sec.querySelectorAll('.pick-card').forEach(card => {
                const show = card.classList.contains('grab-all');
                card.style.display = show ? '' : 'none';
                if (show) hasVisible = true;
            });
            sec.style.display = hasVisible ? '' : 'none';
        });
    });
});

document.getElementById('filterPartial').addEventListener('click', function() {
    setFilter(this, () => {
        document.querySelectorAll('.drawer-section').forEach(sec => {
            let hasVisible = false;
            sec.querySelectorAll('.pick-card').forEach(card => {
                const show = !card.classList.contains('grab-all');
                card.style.display = show ? '' : 'none';
                if (show) hasVisible = true;
            });
            sec.style.display = hasVisible ? '' : 'none';
        });
    });
});

document.getElementById('filterUnchecked').addEventListener('click', function() {
    setFilter(this, () => {
        document.querySelectorAll('.pick-card').forEach(card => {
            card.style.display = card.classList.contains('picked') ? 'none' : '';
        });
        document.querySelectorAll('.drawer-section').forEach(sec => {
            const hasVisible = [...sec.querySelectorAll('.pick-card')].some(c => c.style.display !== 'none');
            sec.style.display = hasVisible ? '' : 'none';
        });
    });
});

// Short filter — items where found > 0 but < needed
document.getElementById('filterShort').addEventListener('click', function() {
    setFilter(this, () => {
        document.querySelectorAll('.drawer-section').forEach(sec => {
            let hasVisible = false;
            sec.querySelectorAll('.pick-card').forEach(card => {
                const found = parseInt(card.dataset.found || '0');
                const need = parseInt(card.dataset.need);
                const show = found > 0 && found < need;
                card.style.display = show ? '' : 'none';
                if (show) hasVisible = true;
            });
            sec.style.display = hasVisible ? '' : 'none';
        });
    });
});

// Has Notes filter
document.getElementById('filterNotes').addEventListener('click', function() {
    setFilter(this, () => {
        document.querySelectorAll('.drawer-section').forEach(sec => {
            let hasVisible = false;
            sec.querySelectorAll('.pick-card').forEach(card => {
                const show = card.classList.contains('has-note-card');
                card.style.display = show ? '' : 'none';
                if (show) hasVisible = true;
            });
            sec.style.display = hasVisible ? '' : 'none';
        });
    });
});

// Export notes
const exportModal = document.getElementById('exportModal');
document.getElementById('exportNotes').addEventListener('click', function() {
    const notes = getNotes();
    const keys = Object.keys(notes);
    const list = document.getElementById('exportNotesList');
    if (keys.length === 0) {
        list.innerHTML = '<p style="color:#999;text-align:center;padding:1rem;">No notes yet.</p>';
    } else {
        let html = '';
        const cards = document.querySelectorAll('.pick-card');
        keys.forEach(i => {
            const card = cards[parseInt(i)];
            if (!card) return;
            const btn = card.querySelector('[data-note-btn]');
            const id = btn.dataset.itemId;
            const label = btn.dataset.itemLabel;
            html += '<div class="export-note-item">' +
                '<span class="export-note-id">' + id.split('-')[0] + '</span> ' +
                '<span class="export-note-name">' + label + '</span>' +
                '<div class="export-note-text">' + notes[i].replace(/</g,'&lt;') + '</div></div>';
        });
        list.innerHTML = html;
    }
    exportModal.classList.add('visible');
});

document.getElementById('exportCopyBtn').addEventListener('click', function() {
    const notes = getNotes();
    const cards = document.querySelectorAll('.pick-card');
    let text = 'Notes for Order #${orderNumber}\\n';
    text += '='.repeat(30) + '\\n';

    // Include short items (found some but not all)
    let hasShorts = false;
    cards.forEach((card, i) => {
        const found = parseInt(card.dataset.found || '0');
        const need = parseInt(card.dataset.need);
        if (found > 0 && found < need) {
            if (!hasShorts) { text += '\\nSHORT ITEMS:\\n'; hasShorts = true; }
            const btn = card.querySelector('[data-note-btn]');
            text += btn.dataset.itemLabel + ' — found ' + found + ' of ' + need;
            if (notes[i]) text += ' [note: ' + notes[i] + ']';
            text += '\\n';
        }
    });

    // Include all notes
    const noteKeys = Object.keys(notes);
    if (noteKeys.length > 0) {
        text += '\\nNOTES:\\n';
        noteKeys.forEach(i => {
            const card = cards[parseInt(i)];
            if (!card) return;
            const btn = card.querySelector('[data-note-btn]');
            const found = parseInt(card.dataset.found || '0');
            const need = parseInt(card.dataset.need);
            text += btn.dataset.itemLabel + ' (' + found + '/' + need + ')\\n  > ' + notes[i] + '\\n\\n';
        });
    }
    navigator.clipboard.writeText(text).then(() => {
        this.textContent = 'Copied!';
        setTimeout(() => { this.textContent = 'Copy to Clipboard'; }, 1500);
    }).catch(() => {
        // Fallback: select text area
        const ta = document.createElement('textarea');
        ta.value = text; document.body.appendChild(ta);
        ta.select(); document.execCommand('copy');
        document.body.removeChild(ta);
        this.textContent = 'Copied!';
        setTimeout(() => { this.textContent = 'Copy to Clipboard'; }, 1500);
    });
});

document.getElementById('exportCloseBtn').addEventListener('click', function() {
    exportModal.classList.remove('visible');
});
exportModal.addEventListener('click', function(e) {
    if (e.target === exportModal) exportModal.classList.remove('visible');
});

// ── Export Full Report ──
document.getElementById('exportReport').addEventListener('click', function() {
    const cards = document.querySelectorAll('.pick-card');
    const notes = getNotes();
    const allChecks = document.querySelectorAll('.pick-check');
    const totalChecked = [...allChecks].filter(c => c.checked).length;

    // Categorize all items
    const picked = [];
    const notPicked = [];
    const short = [];
    const withNotes = [];

    cards.forEach((card, i) => {
        const found = parseInt(card.dataset.found || '0');
        const need = parseInt(card.dataset.need);
        const cb = card.querySelector('.pick-check');
        const noteBtn = card.querySelector('[data-note-btn]');
        const img = card.querySelector('.card-img');
        const note = notes[i] || '';

        const item = {
            index: i,
            id: noteBtn.dataset.itemId.split('-')[0],
            label: noteBtn.dataset.itemLabel,
            name: card.querySelector('.card-name').title || card.querySelector('.card-name').textContent,
            color: card.querySelector('.card-color').textContent.trim(),
            drawer: card.dataset.drawer,
            need: need,
            found: found,
            price: card.querySelector('.card-price').textContent,
            imgSrc: img ? img.src : '',
            note: note,
            checked: cb.checked
        };

        if (note) withNotes.push(item);
        if (found > 0 && found < need) short.push(item);

        if (cb.checked) picked.push(item);
        else notPicked.push(item);
    });

    // Items needing attention = not picked OR short OR has notes (deduplicated)
    const attentionSet = new Set();
    const attention = [];
    [...notPicked, ...short, ...withNotes].forEach(item => {
        if (!attentionSet.has(item.index)) {
            attentionSet.add(item.index);
            attention.push(item);
        }
    });

    // Build the report HTML — professional buyer-facing document
    function itemCard(item) {
        const statusColor = !item.checked ? '#c91a09' : (item.found < item.need ? '#fe8a18' : '#237841');
        const statusLabel = !item.checked ? 'NOT FOUND' : ('SHORT — found ' + item.found + ' of ' + item.need);
        return '<div class="item-card">' +
            '<div class="item-img">' + (item.imgSrc ? '<img src="' + item.imgSrc + '" onerror="this.parentElement.innerHTML=\\'&#x1F9F1;\\';">' : '&#x1F9F1;') + '</div>' +
            '<div class="item-info">' +
            '<div class="item-id">' + item.id + '</div>' +
            '<div class="item-name">' + item.name.replace(/</g,'&lt;') + '</div>' +
            '<div class="item-color">' + item.color.replace(/</g,'&lt;') + '</div>' +
            '<div class="item-qty">Qty ordered: <strong>' + item.need + '</strong></div>' +
            '<div class="item-status" style="color:' + statusColor + ';">' + statusLabel + '</div>' +
            (item.note ? '<div class="item-note">' + item.note.replace(/</g,'&lt;') + '</div>' : '') +
            '</div></div>';
    }

    const reportDate = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });

    const reportHtml = '<!DOCTYPE html><html><head>' +
        '<meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">' +
        '<title>Order #${orderNumber} — ' + MY_STORE_NAME + '</title>' +
        '<style>' +
        '*, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }' +
        'body { font-family: "Segoe UI", system-ui, -apple-system, sans-serif; color: #1a1a1a; background: #fff; print-color-adjust: exact; -webkit-print-color-adjust: exact; }' +

        /* Header bar — LEGO colored stripe */
        '.color-bar { height: 6px; background: linear-gradient(90deg, #c91a09 25%, #f5cd2f 25%, #f5cd2f 50%, #0055bf 50%, #0055bf 75%, #237841 75%); }' +
        '.letterhead { padding: 20px 32px 16px; display: flex; align-items: center; justify-content: space-between; }' +
        '.store-brand { display: flex; align-items: center; gap: 12px; }' +
        '.store-logo { width: 48px; height: 48px; display: flex; flex-direction: column; gap: 2px; }' +
        '.logo-row { display: flex; gap: 2px; }' +
        '.logo-dot { width: 22px; height: 22px; border-radius: 4px; }' +
        '.store-name { font-size: 1.5rem; font-weight: 900; color: #1a1a1a; letter-spacing: -0.5px; }' +
        '.order-badge { text-align: right; }' +
        '.order-badge .num { font-size: 1.4rem; font-weight: 900; color: #0055bf; }' +
        '.order-badge .lbl { font-size: 0.7rem; text-transform: uppercase; color: #888; letter-spacing: 0.5px; }' +
        '.order-badge .date { font-size: 0.8rem; color: #555; margin-top: 2px; }' +
        '.divider { height: 2px; background: #eee; margin: 0 32px; }' +

        /* Alert banner */
        '.alert-banner { background: #fffbf0; border-left: 4px solid #f5cd2f; margin: 16px 32px; padding: 12px 16px; }' +
        '.alert-banner h2 { font-size: 0.95rem; color: #c91a09; margin-bottom: 3px; }' +
        '.alert-banner p { font-size: 0.82rem; color: #555; line-height: 1.5; }' +

        /* Summary strip */
        '.summary-strip { display: flex; gap: 0; margin: 12px 32px; border-radius: 8px; overflow: hidden; border: 2px solid #eee; }' +
        '.sum-box { flex: 1; text-align: center; padding: 8px 6px; border-right: 1px solid #eee; }' +
        '.sum-box:last-child { border-right: none; }' +
        '.sum-box .v { font-size: 1.2rem; font-weight: 900; }' +
        '.sum-box .l { font-size: 0.6rem; text-transform: uppercase; color: #999; letter-spacing: 0.3px; }' +

        /* Item cards — flow naturally for print */
        '.items-section { padding: 8px 32px 16px; }' +
        '.items-section h3 { font-size: 0.85rem; font-weight: 800; color: #0055bf; text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 8px; padding-bottom: 5px; border-bottom: 2px solid #0055bf; }' +
        '.item-card { display: flex; gap: 12px; padding: 10px 0; border-bottom: 1px solid #f0f0f0; page-break-inside: avoid; break-inside: avoid; }' +
        '.item-card:last-child { border-bottom: none; }' +
        '.item-img { width: 64px; min-width: 64px; height: 64px; background: #f8f8f8; border-radius: 6px; border: 1px solid #eee; display: flex; align-items: center; justify-content: center; font-size: 1.8rem; overflow: hidden; }' +
        '.item-img img { width: 100%; height: 100%; object-fit: contain; }' +
        '.item-info { flex: 1; }' +
        '.item-id { font-size: 0.8rem; font-weight: 800; color: #0055bf; }' +
        '.item-name { font-size: 0.85rem; font-weight: 600; color: #333; margin: 1px 0; }' +
        '.item-color { font-size: 0.75rem; color: #777; }' +
        '.item-qty { font-size: 0.78rem; color: #555; margin-top: 3px; }' +
        '.item-status { font-size: 0.8rem; font-weight: 800; margin-top: 2px; }' +
        '.item-note { font-size: 0.78rem; color: #c91a09; margin-top: 3px; font-weight: 600; font-style: italic; }' +

        /* Footer */
        '.report-footer { text-align: center; padding: 16px 32px; border-top: 2px solid #eee; margin-top: 8px; }' +
        '.footer-brand { font-weight: 900; font-size: 0.9rem; color: #c91a09; }' +
        '.footer-msg { font-size: 0.75rem; color: #888; margin-top: 3px; line-height: 1.4; }' +
        '.footer-link { color: #0055bf; text-decoration: none; font-weight: 600; }' +
        '.color-bar-bottom { height: 4px; background: linear-gradient(90deg, #c91a09 25%, #f5cd2f 25%, #f5cd2f 50%, #0055bf 50%, #0055bf 75%, #237841 75%); }' +

        /* Actions bar (screen only) */
        '.actions { text-align: center; padding: 10px; display: flex; gap: 8px; justify-content: center; }' +
        '.actions button { padding: 10px 20px; border: none; border-radius: 8px; font-size: 0.85rem; font-weight: 700; cursor: pointer; }' +
        '.btn-pdf { background: #0055bf; color: #fff; }' +
        '.btn-close { background: #e8e8e8; color: #333; }' +

        /* All-good state */
        '.all-good { text-align: center; padding: 40px 32px; }' +
        '.all-good .icon { font-size: 3rem; margin-bottom: 8px; }' +
        '.all-good h2 { color: #237841; font-size: 1.2rem; }' +
        '.all-good p { color: #666; font-size: 0.9rem; margin-top: 4px; }' +

        /* Print — NO break-inside on items-section so items flow onto page 1 */
        '@media print { .actions { display: none !important; } body { background: #fff; } .item-card { break-inside: avoid; } }' +
        '</style></head><body>' +

        /* LEGO color bar + Letterhead */
        '<div class="color-bar"></div>' +
        '<div class="letterhead">' +
        '<div class="store-brand">' +
        '<div class="store-logo">' +
        '<div class="logo-row"><div class="logo-dot" style="background:#c91a09;"></div><div class="logo-dot" style="background:#f5cd2f;"></div></div>' +
        '<div class="logo-row"><div class="logo-dot" style="background:#0055bf;"></div><div class="logo-dot" style="background:#237841;"></div></div>' +
        '</div>' +
        '<div class="store-name">' + MY_STORE_NAME + '</div>' +
        '</div>' +
        '<div class="order-badge"><div class="lbl">Order</div><div class="num">#${orderNumber}</div><div class="date">${buyerName} &bull; ${orderDate.slice(0, 10)}</div></div>' +
        '</div>' +
        '<div class="divider"></div>' +

        /* Actions (screen only) */
        '<div class="actions">' +
        '<button class="btn-pdf" onclick="window.print()">Save as PDF / Print</button>' +
        '<button class="btn-close" onclick="window.close()">Close</button>' +
        '</div>' +

        (attention.length > 0 ?
        /* Alert banner */
        '<div class="alert-banner">' +
        '<h2>Attention Required — ' + attention.length + ' item' + (attention.length !== 1 ? 's' : '') + '</h2>' +
        '<p>The following items from your order could not be fully picked from our inventory. ' +
        'We are reaching out to resolve this as quickly as possible. We apologize for any inconvenience.</p>' +
        '</div>' +

        /* Summary strip */
        '<div class="summary-strip">' +
        '<div class="sum-box"><div class="v">' + cards.length + '</div><div class="l">Ordered</div></div>' +
        '<div class="sum-box"><div class="v" style="color:#237841;">' + totalChecked + '</div><div class="l">Picked</div></div>' +
        '<div class="sum-box"><div class="v" style="color:#c91a09;">' + notPicked.length + '</div><div class="l">Missing</div></div>' +
        '<div class="sum-box"><div class="v" style="color:#fe8a18;">' + short.length + '</div><div class="l">Short</div></div>' +
        '</div>' +

        /* Items — no wrapper break-inside so they flow right after summary */
        '<div class="items-section">' +
        '<h3>Items Requiring Attention</h3>' +
        attention.map(item => itemCard(item)).join('') +
        '</div>'

        :

        /* All good */
        '<div class="all-good"><div class="icon">&#x2705;</div>' +
        '<h2>All ' + cards.length + ' Items Picked Successfully!</h2>' +
        '<p>Your order is complete and ready to ship.</p></div>'
        ) +

        /* Footer */
        '<div class="report-footer">' +
        '<div class="footer-brand">' + MY_STORE_NAME + '</div>' +
        '<div class="footer-msg">Thank you for your order! If you have any questions, please reach out through BrickLink messaging.</div>' +
        '<div style="font-size:0.65rem;color:#bbb;margin-top:6px;">' + reportDate + '</div>' +
        '</div>' +
        '<div class="color-bar-bottom"></div>' +
        '</body></html>';

    const w = window.open('', '_blank');
    w.document.write(reportHtml);
    w.document.close();
});

// Reset — double confirmation
document.getElementById('resetBtn').addEventListener('click', function() {
    if (!confirm('Reset ALL checkboxes, found counts, and notes for this order?')) return;
    if (!confirm('Are you REALLY sure? This cannot be undone — all your picking progress will be lost.')) return;
    document.querySelectorAll('.pick-check, .drawer-check-all-input').forEach(cb => cb.checked = false);
    document.querySelectorAll('.pick-card').forEach(c => {
        c.classList.remove('picked', 'found-partial', 'found-short');
        c.dataset.found = '0';
        updateFoundDisplay(c);
    });
    document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.drawer-section, .pick-card').forEach(el => el.style.display = '');
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(NOTES_KEY);
    applyNotesToCards();
    updateProgress();
});

loadState();
applyNotesToCards();
updateProgress();

// ═══════════════════════════════════════════════════════════════════════════
// CROSS-DEVICE SYNC MODULE (optional — requires Cloudflare Workers KV)
// Pushes state changes to Cloudflare Workers KV via Pages Functions API.
// Polls every 5s for remote changes. Gracefully degrades to localStorage-only.
// ═══════════════════════════════════════════════════════════════════════════
(function() {
    const SYNC_API = '/api/sync';
    const ORDER_ID = '${orderNumber}';
    const POLL_INTERVAL = 5000;      // 5 seconds
    const DEBOUNCE_STATE = 800;      // 800ms for checkbox/stepper changes
    const DEBOUNCE_NOTES = 2000;     // 2s for note typing

    const syncDot = document.getElementById('syncDot');
    const syncIndicator = document.getElementById('syncIndicator');

    // Local timestamp tracking: { cardIndex: ts }
    let localTimestamps = {};
    let dirtyCards = {};          // cards changed locally, waiting to push
    let debounceTimer = null;
    let syncAvailable = null;     // null = unknown, true = connected, false = last attempt failed
    let failCount = 0;            // consecutive failures — used for backoff
    let lastPulledTs = 0;         // last known remote lastUpdated
    let isPushing = false;
    let isPulling = false;

    function setSyncStatus(status, title) {
        syncDot.className = 'sync-dot sync-' + status;
        syncIndicator.title = 'Sync: ' + title;
    }

    // ── Mark a card as dirty (changed locally) ──
    function markDirty(cardIndex, delayMs) {
        const ts = Date.now();
        localTimestamps[cardIndex] = ts;
        dirtyCards[cardIndex] = ts;

        clearTimeout(debounceTimer);
        debounceTimer = setTimeout(pushDirty, delayMs || DEBOUNCE_STATE);
    }

    // ── Push dirty cards to cloud ──
    async function pushDirty() {
        if (isPushing || Object.keys(dirtyCards).length === 0) return;

        isPushing = true;
        setSyncStatus('yellow', 'syncing...');

        const cards = {};
        const notes = getNotes();
        const allCards = document.querySelectorAll('.pick-card');

        for (const [idx, ts] of Object.entries(dirtyCards)) {
            const card = allCards[parseInt(idx)];
            if (!card) continue;
            const cb = card.querySelector('.pick-check');
            cards[idx] = {
                checked: cb.checked,
                found: parseInt(card.dataset.found || '0'),
                note: notes[idx] || '',
                ts: ts
            };
        }

        try {
            const resp = await fetch(SYNC_API, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ orderId: ORDER_ID, cards: cards })
            });
            if (resp.ok) {
                const result = await resp.json();
                lastPulledTs = result.lastUpdated || lastPulledTs;
                dirtyCards = {};  // clear dirty set on success
                syncAvailable = true;
                failCount = 0;
                setSyncStatus('green', 'synced');
            } else {
                throw new Error('HTTP ' + resp.status);
            }
        } catch (e) {
            failCount++;
            syncAvailable = false;
            setSyncStatus('gray', 'offline — retrying...');
        }
        isPushing = false;
    }

    // ── Pull remote state and merge ──
    async function pullRemote() {
        if (isPulling) return;
        // Backoff: after failures, only retry every 6th poll (~30s)
        if (syncAvailable === false && failCount > 0) {
            if (failCount > 1 && Math.random() > 1 / Math.min(failCount, 6)) return;
        }
        isPulling = true;

        try {
            const resp = await fetch(SYNC_API + '?order=' + ORDER_ID);
            if (!resp.ok) throw new Error('HTTP ' + resp.status);

            const data = await resp.json();
            syncAvailable = true;
            failCount = 0;

            if (!data.cards || data.lastUpdated <= lastPulledTs) {
                // Nothing new
                if (Object.keys(dirtyCards).length === 0) setSyncStatus('green', 'synced');
                isPulling = false;
                return;
            }

            lastPulledTs = data.lastUpdated;
            const allCards = document.querySelectorAll('.pick-card');
            const notes = getNotes();
            let stateChanged = false;
            let notesChanged = false;

            for (const [idx, remote] of Object.entries(data.cards)) {
                // Skip cards that have local unsaved changes (dirty)
                if (dirtyCards[idx]) continue;

                const localTs = localTimestamps[idx] || 0;
                if (remote.ts <= localTs) continue;  // local is newer

                // Apply remote state
                const card = allCards[parseInt(idx)];
                if (!card) continue;

                const cb = card.querySelector('.pick-check');
                const need = parseInt(card.dataset.need);

                // Update found count
                const newFound = Math.max(0, Math.min(need, remote.found || 0));
                card.dataset.found = newFound;
                updateFoundDisplay(card);

                // Update checked state
                if (remote.checked) {
                    cb.checked = true;
                    card.classList.add('picked');
                } else {
                    cb.checked = false;
                    card.classList.remove('picked');
                }

                // Update note
                if (remote.note !== undefined) {
                    if (remote.note) notes[idx] = remote.note;
                    else delete notes[idx];
                    notesChanged = true;
                }

                localTimestamps[idx] = remote.ts;
                stateChanged = true;
            }

            if (stateChanged) {
                saveState();    // persist merged state to localStorage
                updateProgress();
            }
            if (notesChanged) {
                saveNotes(notes);
                applyNotesToCards();
            }
            if (Object.keys(dirtyCards).length === 0) setSyncStatus('green', 'synced');

        } catch (e) {
            failCount++;
            syncAvailable = false;
            setSyncStatus('gray', 'offline — retrying...');
        }
        isPulling = false;
    }

    // ── Hook into existing saveState to track dirty cards ──
    const _origSaveState = saveState;
    saveState = function() {
        _origSaveState();  // persist to localStorage as before
    };

    // ── Hook into setFound to mark dirty ──
    const _origSetFound = setFound;
    setFound = function(card, val) {
        _origSetFound(card, val);
        const idx = [...document.querySelectorAll('.pick-card')].indexOf(card);
        if (idx >= 0) markDirty(idx, DEBOUNCE_STATE);
    };

    // ── Hook into saveNotes to mark dirty ──
    const _origSaveNotes = saveNotes;
    saveNotes = function(notes) {
        _origSaveNotes(notes);
        // Mark all cards with notes as dirty
        for (const idx of Object.keys(notes)) {
            markDirty(idx, DEBOUNCE_NOTES);
        }
        // Also handle deleted notes by checking which card just had its note saved
        if (currentNoteCardIndex !== null) {
            markDirty(currentNoteCardIndex, DEBOUNCE_NOTES);
        }
    };

    // ── Hook into reset to clear cloud state ──
    const resetBtn = document.getElementById('resetBtn');
    resetBtn.addEventListener('click', function() {
        // After reset clears localStorage, also clear cloud state
        setTimeout(function() {
            const stateGone = !localStorage.getItem(STORAGE_KEY);
            if (stateGone && syncAvailable) {
                localTimestamps = {};
                dirtyCards = {};
                lastPulledTs = 0;
                fetch(SYNC_API + '?order=' + ORDER_ID, { method: 'DELETE' }).catch(function() {});
            }
        }, 100);
    });

    // ── Sync status click — show info ──
    syncIndicator.addEventListener('click', function() {
        const status = syncAvailable === true ? 'Connected — syncing across devices'
            : syncAvailable === false ? 'Offline — using localStorage only (sync API not available)'
            : 'Connecting...';
        alert('Sync Status: ' + status);
    });

    // ── Initialize: first pull, then start polling ──
    pullRemote().then(function() {
        setInterval(pullRemote, POLL_INTERVAL);
    });
})();
</script>
</body>
</html>`;

    // Write output
    const outputFile = `reports/picklist_order_${orderNumber}.html`;
    fs.writeFileSync(outputFile, html);
    console.log(`\nPick list saved to ${outputFile}`);
    console.log(`\n=== PICK LIST SUMMARY ===`);
    console.log(`Order:         #${orderNumber} (${buyerName})`);
    console.log(`Total lots:    ${totalLots}`);
    console.log(`Total pieces:  ${totalPieces}`);
    console.log(`Drawers:       ${drawerKeys.length}`);
    console.log(`GRAB ALL:      ${grabAllCount} lots (${grabAllPieces} pcs)`);
    console.log(`Count needed:  ${partialCount} lots`);
    console.log(`Order value:   $${parseFloat(orderSubtotal).toFixed(2)}`);
}

main().catch(err => {
    console.error('Error:', err.message);
    process.exit(1);
});
