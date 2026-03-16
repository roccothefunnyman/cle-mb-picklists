/**
 * Cloudflare Pages Worker — Cross-Device Picklist Sync API
 * =========================================================
 * OPTIONAL: Only needed if you want picking progress to sync across devices.
 * Without this, picklists still work perfectly via localStorage (per-device).
 *
 * Routes:
 *   GET    /api/sync?order={orderId}  — Fetch state for an order
 *   PUT    /api/sync                  — Push card changes (merges per-card by timestamp)
 *   DELETE /api/sync?order={orderId}  — Clear state for an order (reset)
 *   *      (everything else)          — Serve static files (picklists, index, etc.)
 *
 * Setup: Create a KV namespace and bind it as PICKLIST_KV in your
 *        Cloudflare Pages project settings. See README for details.
 */

const TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days

const CORS_HEADERS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Content-Type': 'application/json',
};

function json(data, status = 200) {
    return new Response(JSON.stringify(data), { status, headers: CORS_HEADERS });
}

function err(message, status = 400) {
    return json({ error: message }, status);
}

export default {
    async fetch(request, env) {
        const url = new URL(request.url);

        // Only handle /api/sync — everything else goes to static assets
        if (url.pathname !== '/api/sync') {
            return env.ASSETS.fetch(request);
        }

        // CORS preflight
        if (request.method === 'OPTIONS') {
            return new Response(null, { status: 204, headers: CORS_HEADERS });
        }

        const kv = env.PICKLIST_KV;
        if (!kv) {
            return err('KV not configured — add PICKLIST_KV binding in Cloudflare dashboard', 500);
        }

        // GET /api/sync?order={orderId}
        if (request.method === 'GET') {
            const orderId = url.searchParams.get('order');
            if (!orderId) return err('Missing order parameter');

            const data = await kv.get(`order:${orderId}`, 'json');
            return json(data || { cards: {}, lastUpdated: 0 });
        }

        // PUT /api/sync — merge card changes
        if (request.method === 'PUT') {
            let body;
            try {
                body = await request.json();
            } catch (e) {
                return err('Invalid JSON body');
            }

            const { orderId, cards } = body;
            if (!orderId || !cards) return err('Missing orderId or cards');

            const key = `order:${orderId}`;
            const existing = (await kv.get(key, 'json')) || { cards: {}, lastUpdated: 0 };

            let maxTs = existing.lastUpdated || 0;
            for (const [idx, incoming] of Object.entries(cards)) {
                const current = existing.cards[idx];
                const incomingTs = incoming.ts || 0;

                if (!current || incomingTs >= (current.ts || 0)) {
                    existing.cards[idx] = incoming;
                }
                if (incomingTs > maxTs) maxTs = incomingTs;
            }
            existing.lastUpdated = maxTs;

            await kv.put(key, JSON.stringify(existing), { expirationTtl: TTL_SECONDS });
            return json({ ok: true, lastUpdated: existing.lastUpdated });
        }

        // DELETE /api/sync?order={orderId}
        if (request.method === 'DELETE') {
            const orderId = url.searchParams.get('order');
            if (!orderId) return err('Missing order parameter');

            await kv.delete(`order:${orderId}`);
            return json({ ok: true, deleted: orderId });
        }

        return err('Method not allowed', 405);
    }
};
