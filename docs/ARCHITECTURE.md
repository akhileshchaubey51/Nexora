# NEXORA Architecture Overview

## 1. Monorepo Layout
- `shared/` (`@nexora/shared`): Strict TypeScript types, RBAC enums, and Zod validation schemas shared between API and React client.
- `server/` (`@nexora/server`): Express 5 REST API, Socket.IO real-time signaling/collaboration hub, Prisma ORM + PostgreSQL, Multer private upload storage, and configurable AI provider service.
- `client/` (`@nexora/client`): React 19 + Vite + Tailwind CSS v4 + Motion (`motion/react`) + Three.js (`@react-three/fiber` v9) + WebRTC client.

## 2. Database & Zero-Install Local PostgreSQL Strategy
- `server/prisma/schema.prisma` defines 25 PostgreSQL models (`User`, `Profile`, `UserPreference`, `Session`, `VerificationToken`, `Organization`, `Team`, `TeamMember`, `Meeting`, `MeetingSettings`, `MeetingParticipant`, `MeetingInvitation`, `Channel`, `ChannelMember`, `Message`, `MessageReaction`, `FileAsset`, `Attachment`, `Whiteboard`, `WhiteboardObject`, `Project`, `Task`, `TaskComment`, `Notification`, `MeetingTranscript`, `MeetingSummary`, `AuditLog`).
- When `USE_PGLITE=true` (local development default), `server/src/db/client.ts` boots `@electric-sql/pglite` persisted in `server/data/pglite` and exposes a local PostgreSQL TCP socket via `@electric-sql/pglite-socket`, allowing genuine PostgreSQL queries and Prisma operations with zero Docker or external Postgres installation.
- In production, set `USE_PGLITE=false` and `DATABASE_URL=postgresql://...` to connect directly to managed PostgreSQL or Docker Postgres (`docker-compose.yml`).

## 3. Real-Time Media & Signaling
- **Application Signaling:** Authenticated Socket.IO connections verify the JWT access token and check session validity before joining user, channel, whiteboard, or meeting rooms.
- **Media Transport:** Built-in WebRTC Peer Mesh (`RTCPeerConnection`) with configurable STUN/TURN works immediately out-of-the-box for small multi-user rooms and local testing, while `livekit-server-sdk` + `livekit-client` automatically activate SFU mode when `LIVEKIT_URL`, `LIVEKIT_API_KEY`, and `LIVEKIT_API_SECRET` are configured.
- **Transport Encryption:** WebRTC natively encrypts media streams using DTLS-SRTP. NEXORA explicitly avoids claiming full application-level E2EE because server-relayed SFU/transcription/chat persistence features operate on authorized server sessions.

## 4. Security Architecture
- Passwords hashed with `bcryptjs` (cost 12); reset/verification/refresh tokens stored strictly as SHA-256 hashes.
- Short-lived JWT access tokens + HTTP-only refresh token rotation with automatic reuse detection (`TOKEN_REUSE_DETECTED` revokes all active user sessions).
- Server-enforced RBAC middleware (`requireAuth`, `requireRole`, `requireMinRole`) across host controls, private files, and `/api/v1/admin/*`.
- Uploaded files validated by extension + MIME allowlist, saved under randomized storage keys outside any public static directory, and served only after permission checks with `X-Content-Type-Options: nosniff`.
