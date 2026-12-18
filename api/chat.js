const PROVIDERS = [
  { id: "chatgpt", url: "https://api.zyvor.my.id/api/ai/chatgpt", session: true },
  { id: "deepseek", url: "https://api.zyvor.my.id/api/ai/deepseek-v3", session: false },
  { id: "qwen", url: "https://api.zyvor.my.id/api/ai/qwen-coder-v2", session: false },
  { id: "unlimited", url: "https://api.zyvor.my.id/api/ai/unlimited", session: true }
];
const TIMEOUT_MS = 18000;
function extractResult(provider, data) {
  if (provider === "unlimited") return data?.data?.result;
  return data?.result;
}
function isTemporaryFailure(status, body) {
  const msg = String(body?.message || body?.error || "").toLowerCase();
  return [408, 425, 429, 500, 502, 503, 504].includes(status) ||
    /rate.?limit|too many|overload|temporar|timeout|busy|limit/.test(msg);
}
async function callProvider(provider, text, session) {
  const url = new URL(provider.url);
  url.searchParams.set("teks", text);
  if (provider.session) url.searchParams.set("session", session || "");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const started = Date.now();
  try {
    const response = await fetch(url.toString(), {
      method: "GET",
      headers: { "Accept": "application/json" },
      signal: controller.signal
    });
    const body = await response.json().catch(() => ({}));
    const result = extractResult(provider.id, body);
    if (!response.ok || body?.status !== true || typeof result !== "string" || !result.trim()) {
      const error = new Error(body?.message || body?.error || `Provider returned HTTP ${response.status}`);
      error.status = response.status;
      error.temporary = isTemporaryFailure(response.status, body) || !response.ok;
      throw error;
    }
    return { result, latencyMs: Date.now() - started, raw: body };
  } catch (error) {
    if (error.name === "AbortError") {
      const timeout = new Error("Provider timeout");
      timeout.temporary = true;
      throw timeout;
    }
    if (error.temporary === undefined) error.temporary = true;
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
module.exports = async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") return res.status(405).json({ status: false, error: "Method not allowed" });
  const { text, conversationId, providers, messages } = req.body || {};
  if (typeof text !== "string" || !text.trim()) return res.status(400).json({ status: false, error: "Pesan tidak boleh kosong." });
  if (text.length > 45000) return res.status(413).json({ status: false, error: "Pesan terlalu panjang." });
  const orderedIds = Array.isArray(providers) ? providers : [];
  const ordered = [...orderedIds.map(id => PROVIDERS.find(p => p.id === id)).filter(Boolean)];
  for (const p of PROVIDERS) if (!ordered.some(x => x.id === p.id)) ordered.push(p);
  const session = typeof conversationId === "string" ? conversationId : "";
  const failures = [];
  for (let i = 0; i < ordered.length; i++) {
    const provider = ordered[i];
    try {
      const out = await callProvider(provider, text, session);
      return res.status(200).json({
        status: true,
        provider: provider.id,
        result: out.result,
        conversationId: session,
        latencyMs: out.latencyMs,
        switched: i > 0
      });
    } catch (error) {
      failures.push({ provider: provider.id, error: error.message });
      // Only rotate on temporary/rate-limit/provider availability failures.
      // A malformed request or auth/config error should not be silently hidden.
      if (!error.temporary) {
        return res.status(502).json({ status: false, error: `${provider.id}: ${error.message}`, failures });
      }
    }
  }
  return res.status(503).json({
    status: false,
    error: "Semua provider AI sedang sibuk atau mencapai batas. Riwayat percakapan tetap aman.",
    failures
  });
};
