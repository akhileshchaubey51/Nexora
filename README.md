# NEXORA — AI-Powered Real-Time Communication & Collaboration SaaS

> **Connect. Collaborate. Create Without Limits.**

NEXORA is a full-stack real-time collaboration platform combining multi-user WebRTC video conferencing, browser screen sharing, persistent team messaging, secure file sharing, live collaborative whiteboards, Focus Rooms, Kanban task management, optional AI Meeting Memory, and a role-protected Admin Console.

---

## 1. Prerequisites & Local Setup

- **Node.js** 20+ (verified on Node `v26.13.0` + npm `11.20.0`)
- No local PostgreSQL or Docker installation is required for development — NEXORA runs real PostgreSQL locally via persistent **PGlite** (`USE_PGLITE=true`).

### Installation

```bash
git clone <your-repo-url> nexora
cd nexora
npm install
copy .env.example .env
```

### Database Setup & Seeding

```bash
npm run build --workspace=shared
npx --workspace=server prisma generate
npm run db:push
npm run db:seed
```

### Run Local Development

```bash
npm run dev
```

- **Frontend:** http://localhost:5173
- **Backend API & Socket.IO:** http://localhost:4000

---

## 2. Production Deployment

1. Provision PostgreSQL (or use `docker compose up -d postgres livekit` from `docker-compose.yml`).
2. Configure `.env` with strong secrets (`JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`), `NODE_ENV=production`, `USE_PGLITE=false`, `COOKIE_SECURE=true`, `HTTPS` reverse proxy (Nginx/Caddy/Cloudflare), and your `DATABASE_URL`.
3. Optional external services:
   - **STUN/TURN (`coturn`):** Set `TURN_URL`, `TURN_USERNAME`, `TURN_CREDENTIAL` for strict corporate NATs.
   - **LiveKit SFU:** Set `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` to automatically enable SFU scaling for larger meetings.
   - **AI Assistant & Translation:** Set `AI_PROVIDER=gemini` with `GEMINI_API_KEY` (or `AI_PROVIDER=openai` with `OPENAI_API_KEY`). Without a key, NEXORA displays a clear unconfigured notice and never fakes AI outputs.
   - **SMTP:** Configure `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS` for live verification/reset emails.
4. Run migrations and build:
   ```bash
   npx --workspace=server prisma migrate deploy
   npm run build
   npm run start --workspace=server
   ```
   Serve `client/dist` behind your reverse proxy or CDN and proxy `/api` + `/socket.io` to the Node server.

---

## 4. Documentation & Testing

- **Architecture:** [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- **API & Socket Reference:** [docs/API.md](docs/API.md)
- **Run Automated Tests:**
  ```bash
  npm test
  ```

---

## 5. Known Limitations & Infrastructure Notes

- **WebRTC Mesh Scale:** Local default mode uses Peer-to-Peer WebRTC mesh (ideal for 2–6 participants). Larger multi-party rooms should configure the included LiveKit SFU adapter (`LIVEKIT_*` env vars) and TURN server.
- **Browser Live Captions:** Language Bridge live speech-to-text uses the browser `SpeechRecognition` API (supported in Chromium browsers such as Chrome and Edge); unsupported browsers show a clear warning.
- **Malware Scanning:** Uploaded files are validated by extension, MIME type, size limit, and SHA-256 digest; production deployments handling untrusted uploads should attach ClamAV or cloud object storage scanning.
