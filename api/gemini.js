/*
 * MindPath — Gemini proxy (Vercel serverless function).
 *
 * Keeps the Google Gemini API key SERVER-SIDE: the browser calls /api/gemini,
 * and this function injects the key from the GEMINI_API_KEY environment variable
 * before forwarding the request to Google. The key is never shipped to the client
 * and never committed to the repo — set it in Vercel → Project → Settings →
 * Environment Variables (GEMINI_API_KEY), or in a local .env.local for `vercel dev`.
 *
 * Request body: { model?: string, payload: <Gemini generateContent body> }
 * Response:     the raw Gemini JSON (status passed through).
 */
module.exports = async (req, res) => {
  // Basic CORS for same-origin use; tighten if you embed elsewhere.
  res.setHeader('Access-Control-Allow-Origin', req.headers.origin || '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') { res.status(204).end(); return; }
  if (req.method !== 'POST') { res.status(405).json({ error: 'Use POST' }); return; }

  const key = process.env.GEMINI_API_KEY;
  if (!key) { res.status(500).json({ error: 'GEMINI_API_KEY is not configured on the server' }); return; }

  let body = req.body;
  if (!body || typeof body === 'string') {
    try { body = body ? JSON.parse(body) : await readJson(req); } catch (e) { body = {}; }
  }
  const model = (body && typeof body.model === 'string' && body.model) || 'gemini-2.0-flash';
  const payload = (body && body.payload) || {};

  // Light guardrail: reject absurdly large payloads (defensive, avoids abuse).
  if (JSON.stringify(payload).length > 60000) { res.status(413).json({ error: 'Payload too large' }); return; }

  try {
    const r = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${key}`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }
    );
    const text = await r.text();
    res.status(r.status).setHeader('Content-Type', 'application/json');
    res.send(text);
  } catch (e) {
    res.status(502).json({ error: 'Upstream Gemini request failed' });
  }
};

function readJson(req) {
  return new Promise((resolve) => {
    let d = '';
    req.on('data', (c) => { d += c; });
    req.on('end', () => { try { resolve(JSON.parse(d || '{}')); } catch (e) { resolve({}); } });
    req.on('error', () => resolve({}));
  });
}
