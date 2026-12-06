# NEXORA REST & Socket.IO API Reference

Base URL: `/api/v1`  
Authentication: Bearer JWT Access Token (`Authorization: Bearer <token>`) + HTTP-only Refresh Cookie (`nexora_refresh` on `/api/v1/auth`).

---

## 1. Health & Auth (`/auth`, `/health`)
- `GET /health` — Service health & uptime.
- `POST /auth/register` — Create user, profile, preferences, verification token, and initial session.
- `POST /auth/login` — Authenticate credentials and issue rotating access/refresh tokens.
- `POST /auth/refresh` — Rotate refresh token with reuse detection (revokes session family on replay).
- `POST /auth/logout` — Revoke current session and update presence when last session closes.
- `GET /auth/me` — Return authenticated user profile & preferences.
- `POST /auth/verify-email` — Consume email verification token.
- `POST /auth/forgot-password` — Issue password reset token.
- `POST /auth/reset-password` — Reset password and revoke active sessions.
- `GET /auth/sessions` / `DELETE /auth/sessions/:id` — List & revoke active device sessions.

## 2. Users, Contacts & Dashboard (`/users`, `/dashboard`)
- `GET /dashboard` — Aggregated upcoming/recent meetings, active Focus Rooms, unread messages, pending tasks, AI insights, quick contacts, recent files.
- `GET /users/contacts?q=` — Search active workspace members & presence.
- `PATCH /users/profile` — Update display name, title, bio, timezone, presence.
- `PATCH /users/preferences` — Update theme, reduced motion, Language Bridge defaults, bandwidth mode.
- `GET /users/search?q=` — Global search across meetings, contacts, files, tasks, rooms.

## 3. Meetings & WebRTC (`/meetings`)
- `GET /meetings/ice-config` — Active media mode (`webrtc-mesh` or `livekit`) and STUN/TURN configuration.
- `GET /meetings` — List workspace meetings with host, settings, participants, and summaries.
- `POST /meetings` — Create instant (`LIVE`) or scheduled (`SCHEDULED`) meeting with unique `NXR-XXXX-XXXX` code, room chat channel, and meeting whiteboard.
- `GET /meetings/:idOrCode` — Fetch full meeting metadata.
- `POST /meetings/:id/join` — Join room (evaluates lock status, waiting room, admission, and optional LiveKit JWT).
- `POST /meetings/:id/invite` — Send email invitation & real-time notification.
- `PATCH /meetings/:id/host-action` — Host/Admin controls: `ADMIT`, `DENY`, `REMOVE`, `LOCK`, `UNLOCK`, `MUTE_ALL`, `TOGGLE_WAITING_ROOM`, `END_MEETING`.
- `POST /meetings/:id/leave` — Mark participant departure.

## 4. Focus Rooms (`/rooms`)
- `GET /rooms` / `POST /rooms` / `GET /rooms/:id` / `POST /rooms/:id/join`

## 5. Chat & Messaging (`/chat`)
- `GET /chat/channels` / `POST /chat/channels`
- `GET /chat/channels/:id/messages?q=` — Load channel messages & update read receipt (`lastReadAt`).
- `POST /chat/channels/:id/messages` — Send message with optional reply thread (`parentId`) and attachments (`fileIds`).
- `PATCH /chat/messages/:id` — Edit own message or toggle pin.
- `DELETE /chat/messages/:id` — Soft-delete message (owner or admin).
- `POST /chat/messages/:id/reactions` — Toggle emoji reaction.

## 6. Files (`/files`)
- `GET /files?q=&teamId=` — Search accessible files.
- `POST /files/upload` — Multipart upload (extension/MIME allowlist, size limit, SHA-256 hash, randomized storage key).
- `GET /files/:id/download?inline=1` — Access-controlled download/preview with `X-Content-Type-Options: nosniff`.
- `DELETE /files/:id` — Owner/Admin file deletion.

## 7. Collaborative Whiteboards (`/whiteboards`)
- `GET /whiteboards` / `POST /whiteboards` / `GET /whiteboards/:id`
- `PATCH /whiteboards/:id` — Toggle `EDIT_ALL` / `VIEW_ONLY` permission mode.
- `POST /whiteboards/:id/objects` — Upsert strokes, shapes, text, and sticky notes.
- `POST /whiteboards/:id/objects/:objectId/vote` — Increment vote counter.
- `DELETE /whiteboards/:id/objects/:objectId` / `POST /whiteboards/:id/clear`

## 8. Tasks & Projects (`/tasks`)
- `GET /tasks/projects` / `POST /tasks/projects`
- `GET /tasks` / `POST /tasks` / `PATCH /tasks/:id` / `DELETE /tasks/:id`
- `POST /tasks/:id/comments`

## 9. AI Assistant & Meeting Memory (`/ai`)
- `GET /ai/status` — Provider configuration state (`configured: boolean`).
- `POST /ai/meetings/:meetingId/transcript` — Persist speech transcript segment.
- `POST /ai/meetings/:meetingId/summarize` — Generate structured summary (returns `503 AI_NOT_CONFIGURED` if no API key is configured).
- `GET /ai/memory?q=` — Searchable archive of summaries, decisions, tasks, and transcripts.
- `POST /ai/memory/ask` — Q&A across authorized Meeting Memory.
- `POST /ai/translate` — Live caption translation when AI provider is configured.

## 10. Notifications & Admin (`/notifications`, `/admin`)
- `GET /notifications` / `PATCH /notifications/:id/read` / `POST /notifications/read-all`
- `GET /admin/overview` (`PLATFORM_ADMIN` only) — Real DB & system health metrics + audit logs.
- `GET /admin/users` / `PATCH /admin/users/:id` (`PLATFORM_ADMIN` only) — Role & suspension controls.

---

## Real-Time Socket.IO Events
- `channel:join`, `channel:leave`, `chat:typing`, `chat:message`, `chat:message-updated`, `chat:message-deleted`, `chat:reactions-updated`
- `whiteboard:join`, `whiteboard:leave`, `whiteboard:cursor`, `whiteboard:op`
- `meeting:join`, `meeting:leave`, `meeting:peers`, `meeting:peer-joined`, `meeting:peer-updated`, `meeting:peer-left`, `webrtc:signal`, `meeting:media-state`, `meeting:reaction`, `meeting:caption`, `meeting:host-broadcast`, `meeting:host-event`, `meeting:waiting-updated`
- `notification:new`, `presence:update`
