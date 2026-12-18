const PROVIDERS = [
  { id: "chatgpt", url: "https://api.zyvor.my.id/api/ai/chatgpt", session: true },
  { id: "deepseek", url: "https://api.zyvor.my.id/api/ai/deepseek-v3", session: false },
  { id: "qwen", url: "https://api.zyvor.my.id/api/ai/qwen-coder-v2", session: false },
  { id: "unlimited", url: "https://api.zyvor.my.id/api/ai/unlimited", session: true }
];

// Batas waktu. TOTAL_BUDGET_MS harus lebih kecil dari maxDuration di vercel.json (60 detik),
// kalau tidak, Vercel mematikan fungsi dan browser cuma dapat error HTML (504).
const TIMEOUT_MS = 13000;
const TOTAL_BUDGET_MS = 55000;
// API-nya pakai GET (?teks=...), jadi teks yang terlalu panjang bikin URL ditolak server.
const MAX_ENCODED_TEXT = 6000;
const POST_TRY_MS = 8000;

function toText(value) {
  if (typeof value === "string") return value.trim() ? value : null;
  if (value && typeof value === "object") {
    for (const k of ["result", "text", "content", "message", "response", "answer"]) {
      if (typeof value[k] === "string" && value[k].trim()) return value[k];
    }
  }
  return null;
}

// Toleran terhadap beberapa bentuk respons API.
function extractResult(provider, data) {
  const preferred = provider === "unlimited" ? data?.data?.result : data?.result;
  const candidates = [
    preferred,
    data?.result, data?.data?.result, data?.data?.response,
    data?.response, data?.answer, data?.data
  ];
  for (const c of candidates) {
    const t = toText(c);
    if (t) return t;
  }
  return null;
}

function explicitFailure(body) {
  const s = String(body?.status).toLowerCase();
  return body?.status === false || body?.success === false ||
    ["error", "failed", "fail", "false"].includes(s);
}

function fitText(text) {
  let t = text;
  // Buang bagian paling awal (konteks lama) sampai muat di URL.
  while (encodeURIComponent(t).length > MAX_ENCODED_TEXT && t.length > 500) {
    t = t.slice(Math.max(200, Math.floor(t.length * 0.1)));
  }
  return t;
}

async function request(provider, url, init, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const started = Date.now();
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    const raw = await response.text();
    let body = {};
    try { body = JSON.parse(raw); } catch { /* bukan JSON */ }
    const result = extractResult(provider.id, body);
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${String(body?.message || body?.error || raw).slice(0, 120)}`);
    }
    if (explicitFailure(body)) {
      throw new Error(String(body?.message || body?.error || "Provider mengembalikan status gagal").slice(0, 120));
    }
    if (!result) {
      throw new Error("Respons kosong / format tidak dikenali: " + raw.slice(0, 120));
    }
    return { result, latencyMs: Date.now() - started };
  } catch (error) {
    if (error.name === "AbortError") throw new Error("Timeout");
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function callProvider(provider, fullText, session, timeoutMs) {
  const isLong = encodeURIComponent(fullText).length > MAX_ENCODED_TEXT;

  // Pesan panjang: coba POST dulu (tidak kena batas panjang URL).
  if (isLong) {
    try {
      const out = await request(provider, provider.url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: JSON.stringify({ teks: fullText, ...(provider.session ? { session: session || "" } : {}) })
      }, Math.min(timeoutMs, POST_TRY_MS));
      return { ...out, truncated: false };
    } catch (e) {
      console.error(`[chat] ${provider.id} POST gagal, pakai GET terpotong:`, e.message);
    }
  }

  const text = isLong ? fitText(fullText) : fullText;
  const url = new URL(provider.url);
  url.searchParams.set("teks", text);
  if (provider.session) url.searchParams.set("session", session || "");
  const out = await request(provider, url.toString(), {
    method: "GET",
    headers: { "Accept": "application/json" }
  }, timeoutMs);
  return { ...out, truncated: text.length < fullText.length };
}

module.exports = async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") return res.status(405).json({ status: false, error: "Method not allowed" });

  const { text, conversationId, providers } = req.body || {};
  if (typeof text !== "string" || !text.trim()) return res.status(400).json({ status: false, error: "Pesan tidak boleh kosong." });
  if (text.length > 45000) return res.status(413).json({ status: false, error: "Pesan terlalu panjang." });

  const orderedIds = Array.isArray(providers) ? providers : [];
  const ordered = orderedIds.map(id => PROVIDERS.find(p => p.id === id)).filter(Boolean);
  for (const p of PROVIDERS) if (!ordered.some(x => x.id === p.id)) ordered.push(p);

  const session = typeof conversationId === "string" ? conversationId : "";
  const failures = [];
  const t0 = Date.now();

  for (let i = 0; i < ordered.length; i++) {
    const provider = ordered[i];
    const remaining = TOTAL_BUDGET_MS - (Date.now() - t0);
    if (remaining < 3000) {
      failures.push({ provider: provider.id, error: "Dilewati: waktu habis" });
      continue;
    }
    try {
      const out = await callProvider(provider, text, session, Math.min(TIMEOUT_MS, remaining));
      return res.status(200).json({
        status: true,
        provider: provider.id,
        result: out.result,
        conversationId: session,
        latencyMs: out.latencyMs,
        switched: i > 0,
        truncated: out.truncated
      });
    } catch (error) {
      failures.push({ provider: provider.id, error: error.message });
      console.error(`[chat] ${provider.id} gagal:`, error.message);
      // Selalu lanjut ke provider berikutnya.
    }
  }

  return res.status(503).json({
    status: false,
    error: "Semua provider gagal merespons.",
    failures
  });
};
