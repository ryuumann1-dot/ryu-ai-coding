# RyuuX AI — Vercel Coding Assistant

Mobile-first liquid-glass coding assistant with automatic API fallback.

## Deploy to Vercel
1. Upload this project to a GitHub repository.
2. Import that repository in Vercel.
3. Deploy. No API keys are configured in the frontend because the provided endpoints are public endpoints.
4. Test the deployed site's chat endpoint.

## Menambah API
API yang terpasang saat ini: `chatai` (ZyvOR, model `chatgpt`). Untuk menambah API lain:
1. Tambahkan entri di `PROVIDERS` pada `api/chat.js` (`id`, `url`, `session`).
2. Tambahkan nama tampilannya di `providerNames` pada `public/app.js`.
3. Kalau parameter atau format respons API-nya beda, sesuaikan `callProvider()` dan `extractResult()`.

Backend mencoba API sesuai urutan, lalu otomatis lanjut ke API berikutnya kalau gagal.

## Conversation continuity
The upstream endpoints shown accept one `teks` parameter, not a full messages array. The backend therefore sends recent conversation turns as text context along with the latest user prompt. The visible conversation remains the same, and the browser stores all chat threads in localStorage. This is continuity through prompt context, not shared hidden provider memory. Context is limited to recent turns to keep request size manageable.

The API sample responses include `session_id: null`; this project uses the RyuuX conversation ID as the visible thread identity and sends it as `session` to endpoints that support that parameter. The backend does not assume the provider returns a persistent session ID.

## Notes
- "RyuuX AI" identity instruction is added as conversation context by the backend? This client currently asks the model through a coding-oriented UI, but does not guarantee every provider will identify itself exactly as RyuuX AI. Add a system instruction prefix in `api/chat.js` if the provider follows it.
- Frontend uses localStorage for conversation history and theme. Clearing browser/site data removes local history. This is local-device persistence, not account sync.
- Vercel serverless functions have execution time limits. Provider timeout is 18 seconds each; sequential fallback may exceed a deployment's function duration. If that occurs, reduce per-provider timeout or use a Vercel plan/runtime with sufficient duration.
- GSAP and ScrollTrigger load from CDN; Motion loads from jsDelivr ESM. Internet is required for these libraries and Google Fonts.
- Review provider terms, availability, and privacy before sending private code or credentials.
