import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { createApp } from '../app.js';
import { env } from '../config/env.js';
import { initDatabase, closeDatabase, getPrisma } from '../db/client.js';
import { hashPassword } from '../utils/crypto.js';

let app: ReturnType<typeof createApp>;
let pglite: PGlite;
let socketServer: PGLiteSocketServer;

beforeAll(async () => {
  pglite = new PGlite();
  await pglite.waitReady;

  const migrationSql = fs
    .readFileSync(
      path.resolve(process.cwd(), 'prisma/migrations/0001_init/migration.sql'),
      'utf8'
    )
    .replace(/^\uFEFF/, '');
  await pglite.exec(migrationSql);

  socketServer = new PGLiteSocketServer({
    db: pglite,
    host: '127.0.0.1',
    port: 0,
    maxConnections: 20,
  });
  await socketServer.start();
  const conn = socketServer.getServerConn();
  const url = `postgresql://postgres:postgres@${conn}/postgres?sslmode=disable&connection_limit=5`;

  await initDatabase({ forceUrl: url });
  app = createApp();
}, 30000);

afterAll(async () => {
  await closeDatabase();
  await socketServer?.stop().catch(() => undefined);
  await pglite?.close().catch(() => undefined);
});

describe('NEXORA API & Security Integration Suite', () => {
  let userToken = '';
  let userId = '';
  let adminToken = '';
  let meetingId = '';
  let meetingCode = '';
  let channelId = '';
  let boardId = '';
  let taskId = '';
  let uploadedFileId = '';

  it('GET /api/v1/health returns ok', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
  });

  it('rejects unauthenticated access to protected routes', async () => {
    const res = await request(app).get('/api/v1/dashboard');
    expect(res.status).toBe(401);
  });

  it('registers a user, enforces password strength, and logs in with refresh rotation', async () => {
    const weakRes = await request(app).post('/api/v1/auth/register').send({
      email: 'weak@nexora.test',
      password: '123',
      displayName: 'Weak',
    });
    expect(weakRes.status).toBe(400);

    const regRes = await request(app).post('/api/v1/auth/register').send({
      email: 'alice@nexora.test',
      password: 'Password123',
      displayName: 'Alice Tester',
      title: 'QA Engineer',
    });
    expect(regRes.status).toBe(201);
    expect(regRes.body.accessToken).toBeTruthy();
    userId = regRes.body.user.id;
    userToken = regRes.body.accessToken;

    const dupRes = await request(app).post('/api/v1/auth/register').send({
      email: 'alice@nexora.test',
      password: 'Password123',
      displayName: 'Alice Dup',
    });
    expect(dupRes.status).toBe(409);

    const cookies = regRes.headers['set-cookie'] as unknown as string[] | undefined;
    expect(cookies).toBeDefined();

    // Refresh token rotation
    const refreshRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', cookies || []);
    expect(refreshRes.status).toBe(200);
    expect(refreshRes.body.accessToken).toBeTruthy();
    userToken = refreshRes.body.accessToken;

    // Reusing old refresh token must fail & revoke session family
    const reuseRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', cookies || []);
    expect(reuseRes.status).toBe(401);
    expect(reuseRes.body.error.code).toBe('TOKEN_REUSE_DETECTED');

    // Re-login fresh session
    const loginRes = await request(app).post('/api/v1/auth/login').send({
      email: 'alice@nexora.test',
      password: 'Password123',
    });
    expect(loginRes.status).toBe(200);
    userToken = loginRes.body.accessToken;
  });

  it('enforces server-side RBAC on admin routes', async () => {
    const denied = await request(app)
      .get('/api/v1/admin/overview')
      .set('Authorization', `Bearer ${userToken}`);
    expect(denied.status).toBe(403);

    const prisma = getPrisma();
    await prisma.user.create({
      data: {
        email: 'root@nexora.test',
        passwordHash: await hashPassword('AdminPass123'),
        role: 'PLATFORM_ADMIN',
        emailVerified: true,
        profile: { create: { displayName: 'Root Admin' } },
        preferences: { create: {} },
      },
    });

    const adminLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'root@nexora.test',
      password: 'AdminPass123',
    });
    adminToken = adminLogin.body.accessToken;

    const ok = await request(app)
      .get('/api/v1/admin/overview')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(ok.status).toBe(200);
    expect(ok.body.metrics.totalUsers).toBeGreaterThanOrEqual(2);
  });

  it('creates meetings, enforces host controls, and handles joining', async () => {
    const createRes = await request(app)
      .post('/api/v1/meetings')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ title: 'Integration QA Sync', waitingRoomEnabled: true });

    expect(createRes.status).toBe(201);
    meetingId = createRes.body.meeting.id;
    meetingCode = createRes.body.meeting.code;
    expect(meetingCode).toMatch(/^NXR-/);

    const getRes = await request(app)
      .get(`/api/v1/meetings/${meetingCode}`)
      .set('Authorization', `Bearer ${userToken}`);
    expect(getRes.status).toBe(200);

    // Second user joins and hits waiting room
    const reg2 = await request(app).post('/api/v1/auth/register').send({
      email: 'bob@nexora.test',
      password: 'Password123',
      displayName: 'Bob Peer',
    });
    const bobToken = reg2.body.accessToken;

    const joinRes = await request(app)
      .post(`/api/v1/meetings/${meetingId}/join`)
      .set('Authorization', `Bearer ${bobToken}`);
    expect(joinRes.status).toBe(200);
    expect(joinRes.body.admissionStatus).toBe('WAITING');

    // Non-host cannot trigger host-action
    const nonHost = await request(app)
      .patch(`/api/v1/meetings/${meetingId}/host-action`)
      .set('Authorization', `Bearer ${bobToken}`)
      .send({ action: 'LOCK' });
    expect(nonHost.status).toBe(403);

    // Host admits Bob
    const admit = await request(app)
      .patch(`/api/v1/meetings/${meetingId}/host-action`)
      .set('Authorization', `Bearer ${userToken}`)
      .send({ action: 'ADMIT', targetUserId: reg2.body.user.id });
    expect(admit.status).toBe(200);

    // Host/Team Leader can lock member mics, and Team Leader cannot remove Meeting Creator
    const lockMics = await request(app)
      .patch(`/api/v1/meetings/${meetingId}/host-action`)
      .set('Authorization', `Bearer ${userToken}`)
      .send({ action: 'TOGGLE_MIC_LOCK' });
    expect(lockMics.status).toBe(200);
    expect(lockMics.body.meeting.settings.allowMic).toBe(false);

    const prisma = getPrisma();
    await prisma.user.update({ where: { id: reg2.body.user.id }, data: { role: 'TEAM_ADMIN' } });
    const removeCreator = await request(app)
      .patch(`/api/v1/meetings/${meetingId}/host-action`)
      .set('Authorization', `Bearer ${bobToken}`)
      .send({ action: 'REMOVE', targetUserId: userId });
    expect(removeCreator.status).toBe(403);
    expect(removeCreator.body.error.code).toBe('CANNOT_REMOVE_ADMIN');

    // Live attendance snapshot includes join/left/present tracking
    const attRes = await request(app)
      .get(`/api/v1/meetings/${meetingId}/attendance`)
      .set('Authorization', `Bearer ${userToken}`);
    expect(attRes.status).toBe(200);
    expect(attRes.body.summary.currentlyPresent).toBeGreaterThanOrEqual(1);
    expect(attRes.body.records.some((r: { email: string; firstJoinedAt: string | null }) => r.email === 'alice@nexora.test' && Boolean(r.firstJoinedAt))).toBe(true);
  });

  it('persists chat messages, reactions, and enforces channel membership', async () => {
    const chRes = await request(app)
      .post('/api/v1/chat/channels')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ type: 'GROUP', name: 'QA Room', memberIds: [userId] });
    expect(chRes.status).toBe(201);
    channelId = chRes.body.channel.id;

    const msgRes = await request(app)
      .post(`/api/v1/chat/channels/${channelId}/messages`)
      .set('Authorization', `Bearer ${userToken}`)
      .send({ content: 'Hello persisted channel!' });
    expect(msgRes.status).toBe(201);

    const reactRes = await request(app)
      .post(`/api/v1/chat/messages/${msgRes.body.message.id}/reactions`)
      .set('Authorization', `Bearer ${userToken}`)
      .send({ emoji: '🔥' });
    expect(reactRes.status).toBe(200);
    expect(reactRes.body.reactions).toHaveLength(1);
  });

  it('validates file uploads, blocks unsafe extensions, and enforces private file access control', async () => {
    const badRes = await request(app)
      .post('/api/v1/files/upload')
      .set('Authorization', `Bearer ${userToken}`)
      .attach('file', Buffer.from('binary'), 'malware.exe');
    expect(badRes.status).toBe(400);

    const okRes = await request(app)
      .post('/api/v1/files/upload')
      .set('Authorization', `Bearer ${userToken}`)
      .field('visibility', 'PRIVATE')
      .attach('file', Buffer.from('NEXORA private spec'), 'spec.txt');
    expect(okRes.status).toBe(201);
    uploadedFileId = okRes.body.file.id;

    const dlOwner = await request(app)
      .get(`/api/v1/files/${uploadedFileId}/download`)
      .set('Authorization', `Bearer ${userToken}`);
    expect(dlOwner.status).toBe(200);

    // Another standard user cannot download Alice's PRIVATE file
    const bobLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'bob@nexora.test',
      password: 'Password123',
    });
    const dlForbidden = await request(app)
      .get(`/api/v1/files/${uploadedFileId}/download`)
      .set('Authorization', `Bearer ${bobLogin.body.accessToken}`);
    expect(dlForbidden.status).toBe(403);
  });

  it('persists whiteboard objects, voting, and tasks CRUD', async () => {
    const bRes = await request(app)
      .post('/api/v1/whiteboards')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ title: 'QA Diagram' });
    expect(bRes.status).toBe(201);
    boardId = bRes.body.board.id;

    const oRes = await request(app)
      .post(`/api/v1/whiteboards/${boardId}/objects`)
      .set('Authorization', `Bearer ${userToken}`)
      .send({
        type: 'sticky',
        payload: { x: 10, y: 20, text: 'Sticky 1', color: '#7965FF' },
      });
    expect(oRes.status).toBe(201);

    const voteRes = await request(app)
      .post(`/api/v1/whiteboards/${boardId}/objects/${oRes.body.object.id}/vote`)
      .set('Authorization', `Bearer ${userToken}`);
    expect(voteRes.status).toBe(200);
    expect(voteRes.body.object.votesCount).toBe(1);

    // Upload a doc/txt file, extract its text, insert on whiteboard, and update Brief/Detailed explanations
    const docUpload = await request(app)
      .post('/api/v1/files/upload')
      .set('Authorization', `Bearer ${userToken}`)
      .field('visibility', 'TEAM')
      .attach('file', Buffer.from('Section 1: System Architecture\nSection 2: Launch Milestones'), 'architecture.txt');
    expect(docUpload.status).toBe(201);

    const extractRes = await request(app)
      .get(`/api/v1/files/${docUpload.body.file.id}/extract`)
      .set('Authorization', `Bearer ${userToken}`);
    expect(extractRes.status).toBe(200);
    expect(extractRes.body.kind).toBe('document');
    expect(extractRes.body.extractedText).toContain('System Architecture');

    const fileObjRes = await request(app)
      .post(`/api/v1/whiteboards/${boardId}/objects`)
      .set('Authorization', `Bearer ${userToken}`)
      .send({
        type: 'file',
        payload: {
          fileId: docUpload.body.file.id,
          fileName: 'architecture.txt',
          kind: 'document',
          x: 40,
          y: 50,
          width: 600,
          height: 440,
          currentPage: 1,
          pagesCount: 1,
          extractedText: extractRes.body.extractedText,
        },
      });
    expect(fileObjRes.status).toBe(201);

    const patchFileObj = await request(app)
      .patch(`/api/v1/whiteboards/${boardId}/objects/${fileObjRes.body.object.id}`)
      .set('Authorization', `Bearer ${userToken}`)
      .send({
        payload: {
          briefExplanation: 'Covers system architecture and milestones.',
          detailedExplanation: 'Detailed breakdown of Section 1 and Section 2.',
        },
      });
    expect(patchFileObj.status).toBe(200);
    expect(patchFileObj.body.object.payloadJson.briefExplanation).toContain('system architecture');

    // Add a stroke and verify scope='ink' erases only ink while keeping file & sticky intact
    await request(app)
      .post(`/api/v1/whiteboards/${boardId}/objects`)
      .set('Authorization', `Bearer ${userToken}`)
      .send({
        type: 'stroke',
        payload: { points: [{ x: 10, y: 10 }, { x: 50, y: 50 }], color: '#DC2626', strokeWidth: 3 },
      });

    const clearInkRes = await request(app)
      .post(`/api/v1/whiteboards/${boardId}/clear`)
      .set('Authorization', `Bearer ${userToken}`)
      .send({ scope: 'ink' });
    expect(clearInkRes.status).toBe(200);

    const boardAfterInkClear = await request(app)
      .get(`/api/v1/whiteboards/${boardId}`)
      .set('Authorization', `Bearer ${userToken}`);
    const remainingTypes = boardAfterInkClear.body.board.objects.map((o: { type: string }) => o.type);
    expect(remainingTypes).toContain('file');
    expect(remainingTypes).toContain('sticky');
    expect(remainingTypes).not.toContain('stroke');

    const tRes = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ title: 'QA Verification Task', priority: 'HIGH' });
    expect(tRes.status).toBe(201);
    taskId = tRes.body.task.id;

    const patchTask = await request(app)
      .patch(`/api/v1/tasks/${taskId}`)
      .set('Authorization', `Bearer ${userToken}`)
      .send({ status: 'DONE' });
    expect(patchTask.status).toBe(200);
    expect(patchTask.body.task.status).toBe('DONE');
  });

  it('reports honest unconfigured AI state without faking summaries', async () => {
    const prevEnv = {
      aiProvider: env.aiProvider,
      groqApiKey: env.groqApiKey,
      geminiApiKey: env.geminiApiKey,
      openaiApiKey: env.openaiApiKey,
    };
    env.aiProvider = 'none';
    env.groqApiKey = '';
    env.geminiApiKey = '';
    env.openaiApiKey = '';

    try {
      const statusRes = await request(app)
        .get('/api/v1/ai/status')
        .set('Authorization', `Bearer ${userToken}`);
      expect(statusRes.status).toBe(200);
      expect(statusRes.body.configured).toBe(false);

      await request(app)
        .post(`/api/v1/ai/meetings/${meetingId}/transcript`)
        .set('Authorization', `Bearer ${userToken}`)
        .send({ speaker: 'Alice', text: 'Testing transcript persistence', timestamp: '00:05' });

      const sumRes = await request(app)
        .post(`/api/v1/ai/meetings/${meetingId}/summarize`)
        .set('Authorization', `Bearer ${userToken}`);
      expect(sumRes.status).toBe(503);
      expect(sumRes.body.error.code).toBe('AI_NOT_CONFIGURED');
    } finally {
      Object.assign(env, prevEnv);
    }
  });
});
