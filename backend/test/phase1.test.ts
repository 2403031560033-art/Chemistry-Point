import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { loadEnv } from '../src/config/env.js';
import { CSRF_HEADER, CSRF_HEADER_VALUE } from '../src/middleware/csrf.js';
import { REFRESH_COOKIE } from '../src/modules/auth/auth.routes.js';
import type { RouteDef } from '../src/http/route.js';
import {
  TEST_DB_URL,
  TEST_JWT_SECRET,
  createTestHarness,
  extractCookieValue,
  seedUser,
  type TestHarness,
} from './helpers.js';

const testDir = dirname(fileURLToPath(import.meta.url));
const backendRoot = resolve(testDir, '..');

describe('Phase 1 — Foundation, Login, Accounts, Permissions & Audit', () => {
  let h: TestHarness;

  beforeAll(async () => {
    h = await createTestHarness();
  });

  beforeEach(async () => {
    await h.resetState();
  });

  afterAll(async () => {
    await h.cleanup();
  });

  it('0. Health and readiness endpoints return 200 when Postgres and Redis are up', async () => {
    const health = await request(h.app).get('/api/v1/health');
    expect(health.status).toBe(200);
    expect(health.body.data.status).toBe('ok');

    const ready = await request(h.app).get('/api/v1/ready');
    expect(ready.status).toBe(200);
    expect(ready.body.data).toEqual({ database: true, redis: true });
  });

  it('1. Good login by ID for ADMIN, TEACHER and STUDENT returns access token + HttpOnly refresh cookie (case-insensitive ID, D-01/D-47)', async () => {
    await seedUser(h.prisma, { role: 'ADMIN', loginId: 'ADM-01', password: 'Strong#Pass1' });
    await seedUser(h.prisma, { role: 'TEACHER', loginId: 'TCH-01', password: 'Strong#Pass2' });
    await seedUser(h.prisma, { role: 'STUDENT', loginId: 'STU-0001', password: 'Strong#Pass3' });

    for (const [idInput, expectedRole] of [
      ['adm-01', 'ADMIN'],
      ['TcH-01', 'TEACHER'],
      ['stu-0001', 'STUDENT'],
    ] as const) {
      const pw = expectedRole === 'ADMIN' ? 'Strong#Pass1' : expectedRole === 'TEACHER' ? 'Strong#Pass2' : 'Strong#Pass3';
      const res = await request(h.app)
        .post('/api/v1/auth/login')
        .send({ loginId: idInput, password: pw });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.accessToken).toEqual(expect.any(String));
      expect(res.body.data.user.role).toBe(expectedRole);
      expect(res.body.data.user).not.toHaveProperty('passwordHash');

      const setCookie = res.headers['set-cookie'];
      const raw = Array.isArray(setCookie) ? setCookie.join(';') : String(setCookie ?? '');
      expect(raw).toContain(`${REFRESH_COOKIE}=`);
      expect(raw).toContain('HttpOnly');
      expect(raw).toContain('Path=/api/v1/auth');
      expect(raw.toLowerCase()).toContain('samesite=lax');
    }
  });

  it('2. Login with email or phone in the ID field is rejected with generic 401 (D-01)', async () => {
    const u = await seedUser(h.prisma, { role: 'STUDENT', loginId: 'STU-0010', password: 'Strong#Pass1' });
    await h.prisma.user.update({
      where: { id: u.id },
      data: { email: 'aarav@example.com', phone: '+919876543210' },
    });

    const byEmail = await request(h.app)
      .post('/api/v1/auth/login')
      .send({ loginId: 'aarav@example.com', password: 'Strong#Pass1' });
    expect(byEmail.status).toBe(401);
    expect(byEmail.body.code).toBe('INVALID_CREDENTIALS');

    const byPhone = await request(h.app)
      .post('/api/v1/auth/login')
      .send({ loginId: '+919876543210', password: 'Strong#Pass1' });
    expect(byPhone.status).toBe(401);
    expect(byPhone.body.code).toBe('INVALID_CREDENTIALS');
  });

  it('3. Wrong password, unknown ID, INACTIVE user and ARCHIVED user return the exact same generic 401 (D-10)', async () => {
    await seedUser(h.prisma, { role: 'STUDENT', loginId: 'STU-ACT', password: 'Strong#Pass1', status: 'ACTIVE' });
    await seedUser(h.prisma, { role: 'STUDENT', loginId: 'STU-INA', password: 'Strong#Pass1', status: 'INACTIVE' });
    await seedUser(h.prisma, { role: 'STUDENT', loginId: 'STU-ARC', password: 'Strong#Pass1', status: 'ARCHIVED' });

    const rWrongPw = await request(h.app).post('/api/v1/auth/login').send({ loginId: 'STU-ACT', password: 'WrongPassword9!' });
    const rUnknown = await request(h.app).post('/api/v1/auth/login').send({ loginId: 'NO-SUCH-ID', password: 'Strong#Pass1' });
    const rInactive = await request(h.app).post('/api/v1/auth/login').send({ loginId: 'STU-INA', password: 'Strong#Pass1' });
    const rArchived = await request(h.app).post('/api/v1/auth/login').send({ loginId: 'STU-ARC', password: 'Strong#Pass1' });

    for (const r of [rWrongPw, rUnknown, rInactive, rArchived]) {
      expect(r.status).toBe(401);
      expect(r.body.code).toBe('INVALID_CREDENTIALS');
      expect(r.body.message).toBe(rWrongPw.body.message);
    }
  });

  it('4. Expired access token returns 401 TOKEN_EXPIRED; tampered token returns 401 UNAUTHENTICATED', async () => {
    const u = await seedUser(h.prisma, { role: 'STUDENT', loginId: 'STU-TOK', password: 'Strong#Pass1' });
    const login = await request(h.app).post('/api/v1/auth/login').send({ loginId: 'STU-TOK', password: 'Strong#Pass1' });
    const goodToken: string = login.body.data.accessToken;
    const decoded = jwt.decode(goodToken) as { sid: string };

    const expiredToken = jwt.sign({ sid: decoded.sid, role: u.role }, TEST_JWT_SECRET, {
      algorithm: 'HS256',
      subject: u.id,
      expiresIn: -10,
      issuer: 'coachingos-api',
      audience: 'coachingos-web',
    });

    const resExp = await request(h.app).get('/api/v1/auth/me').set('Authorization', `Bearer ${expiredToken}`);
    expect(resExp.status).toBe(401);
    expect(resExp.body.code).toBe('TOKEN_EXPIRED');

    const tampered = `${goodToken.slice(0, -4)}xxxx`;
    const resTampered = await request(h.app).get('/api/v1/auth/me').set('Authorization', `Bearer ${tampered}`);
    expect(resTampered.status).toBe(401);
    expect(resTampered.body.code).toBe('UNAUTHENTICATED');
  });

  it('5. Refresh token rotation and reuse detection revoke the session and write AUTH_REFRESH_REUSE_DETECTED', async () => {
    await seedUser(h.prisma, { role: 'STUDENT', loginId: 'STU-ROT', password: 'Strong#Pass1' });
    const login = await request(h.app).post('/api/v1/auth/login').send({ loginId: 'STU-ROT', password: 'Strong#Pass1' });
    const rt1 = extractCookieValue(login.headers['set-cookie'], REFRESH_COOKIE);
    expect(rt1).toBeDefined();

    // Rotate once
    const ref1 = await request(h.app)
      .post('/api/v1/auth/refresh')
      .set(CSRF_HEADER, CSRF_HEADER_VALUE)
      .set('Cookie', `${REFRESH_COOKIE}=${rt1}`);
    expect(ref1.status).toBe(200);
    const rt2 = extractCookieValue(ref1.headers['set-cookie'], REFRESH_COOKIE);
    expect(rt2).toBeDefined();
    expect(rt2).not.toBe(rt1);

    // Move rotatedAt back past the 10-second multi-tab grace window to simulate replay of stolen rt1
    await h.prisma.refreshToken.updateMany({
      data: { rotatedAt: new Date(Date.now() - 30_000) },
    });

    // Presenting old rt1 triggers reuse detection
    const reuseRes = await request(h.app)
      .post('/api/v1/auth/refresh')
      .set(CSRF_HEADER, CSRF_HEADER_VALUE)
      .set('Cookie', `${REFRESH_COOKIE}=${rt1}`);
    expect(reuseRes.status).toBe(401);

    // Even the newer rt2 is now invalid because the whole session was revoked
    const afterReuse = await request(h.app)
      .post('/api/v1/auth/refresh')
      .set(CSRF_HEADER, CSRF_HEADER_VALUE)
      .set('Cookie', `${REFRESH_COOKIE}=${rt2}`);
    expect(afterReuse.status).toBe(401);

    const audit = await h.prisma.auditLog.findFirst({
      where: { action: 'AUTH_REFRESH_REUSE_DETECTED' },
    });
    expect(audit).not.toBeNull();
  });

  it('6. Sessions expire 7 days from login (absolute, D-44) and reject both access and refresh', async () => {
    await seedUser(h.prisma, { role: 'STUDENT', loginId: 'STU-EXP', password: 'Strong#Pass1' });
    const login = await request(h.app).post('/api/v1/auth/login').send({ loginId: 'STU-EXP', password: 'Strong#Pass1' });
    const token: string = login.body.data.accessToken;
    const rt = extractCookieValue(login.headers['set-cookie'], REFRESH_COOKIE);

    await h.prisma.session.updateMany({
      data: { expiresAt: new Date(Date.now() - 1000) },
    });

    const meRes = await request(h.app).get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`);
    expect(meRes.status).toBe(401);
    expect(meRes.body.code).toBe('SESSION_EXPIRED');

    const refRes = await request(h.app)
      .post('/api/v1/auth/refresh')
      .set(CSRF_HEADER, CSRF_HEADER_VALUE)
      .set('Cookie', `${REFRESH_COOKIE}=${rt}`);
    expect(refRes.status).toBe(401);
    expect(refRes.body.code).toBe('SESSION_EXPIRED');
  });

  it('7. One active session for Student and Teacher: logging in on device B immediately invalidates device A with SESSION_REPLACED (D-04, D-51)', async () => {
    for (const [role, loginId] of [
      ['STUDENT', 'STU-ONE'],
      ['TEACHER', 'TCH-ONE'],
    ] as const) {
      await seedUser(h.prisma, { role, loginId, password: 'Strong#Pass1' });

      const devA = await request(h.app).post('/api/v1/auth/login').send({ loginId, password: 'Strong#Pass1' });
      const tokenA: string = devA.body.data.accessToken;
      const rtA = extractCookieValue(devA.headers['set-cookie'], REFRESH_COOKIE);

      const devB = await request(h.app).post('/api/v1/auth/login').send({ loginId, password: 'Strong#Pass1' });
      const tokenB: string = devB.body.data.accessToken;

      // Device A access token is cut off immediately (does not wait 15 min)
      const meA = await request(h.app).get('/api/v1/auth/me').set('Authorization', `Bearer ${tokenA}`);
      expect(meA.status).toBe(401);
      expect(meA.body.code).toBe('SESSION_REPLACED');

      // Device A refresh token also returns SESSION_REPLACED
      const refA = await request(h.app)
        .post('/api/v1/auth/refresh')
        .set(CSRF_HEADER, CSRF_HEADER_VALUE)
        .set('Cookie', `${REFRESH_COOKIE}=${rtA}`);
      expect(refA.status).toBe(401);
      expect(refA.body.code).toBe('SESSION_REPLACED');

      // Device B works normally
      const meB = await request(h.app).get('/api/v1/auth/me').set('Authorization', `Bearer ${tokenB}`);
      expect(meB.status).toBe(200);
    }
  });

  it('8. Admin accounts are not limited to one session: concurrent Admin logins both stay valid (D-04)', async () => {
    await seedUser(h.prisma, { role: 'ADMIN', loginId: 'ADM-MULTI', password: 'Strong#Pass1' });

    const devA = await request(h.app).post('/api/v1/auth/login').send({ loginId: 'ADM-MULTI', password: 'Strong#Pass1' });
    const devB = await request(h.app).post('/api/v1/auth/login').send({ loginId: 'ADM-MULTI', password: 'Strong#Pass1' });

    const meA = await request(h.app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${devA.body.data.accessToken}`);
    const meB = await request(h.app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${devB.body.data.accessToken}`);

    expect(meA.status).toBe(200);
    expect(meB.status).toBe(200);
  });

  it('9. Forced password change at first login blocks other APIs with 403 PASSWORD_CHANGE_REQUIRED until changed (D-02)', async () => {
    await seedUser(h.prisma, {
      role: 'ADMIN',
      loginId: 'ADM-FIRST',
      password: 'Temp#Password1',
      mustChangePassword: true,
    });

    const login = await request(h.app)
      .post('/api/v1/auth/login')
      .send({ loginId: 'ADM-FIRST', password: 'Temp#Password1' });
    const token: string = login.body.data.accessToken;
    expect(login.body.data.user.mustChangePassword).toBe(true);

    // Calling an admin endpoint before changing password -> 403 PASSWORD_CHANGE_REQUIRED
    const blocked = await request(h.app).get('/api/v1/admin/users').set('Authorization', `Bearer ${token}`);
    expect(blocked.status).toBe(403);
    expect(blocked.body.code).toBe('PASSWORD_CHANGE_REQUIRED');

    // /auth/me is allowed so the frontend can load the user
    const me = await request(h.app).get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`);
    expect(me.status).toBe(200);

    // Changing to the SAME password as the Admin-set one is rejected (D-43)
    const samePw = await request(h.app)
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${token}`)
      .send({ currentPassword: 'Temp#Password1', newPassword: 'Temp#Password1' });
    expect(samePw.status).toBe(400);
    expect(samePw.body.code).toBe('WEAK_PASSWORD');

    // Changing to a valid new password clears mustChangePassword and unlocks APIs
    const changed = await request(h.app)
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${token}`)
      .send({ currentPassword: 'Temp#Password1', newPassword: 'MyNew#Personal99' });
    expect(changed.status).toBe(200);
    expect(changed.body.data.user.mustChangePassword).toBe(false);

    const nowAllowed = await request(h.app).get('/api/v1/admin/users').set('Authorization', `Bearer ${token}`);
    expect(nowAllowed.status).toBe(200);
  });

  it('10. Password rules (D-43): minimum 8 chars, common passwords blocked, cannot equal loginId', async () => {
    await seedUser(h.prisma, { role: 'ADMIN', loginId: 'ADM-PW', password: 'Strong#Pass1' });
    const login = await request(h.app).post('/api/v1/auth/login').send({ loginId: 'ADM-PW', password: 'Strong#Pass1' });
    const token: string = login.body.data.accessToken;

    for (const bad of ['short1!', 'password123', 'qwerty123', 'STU-WEAK-01']) {
      const res = await request(h.app)
        .post('/api/v1/admin/users')
        .set('Authorization', `Bearer ${token}`)
        .send({
          role: 'STUDENT',
          loginId: 'STU-WEAK-01',
          name: 'Test Student',
          initialPassword: bad,
        });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('WEAK_PASSWORD');
    }
  });

  it('11. Admin password reset revokes active sessions, sets mustChangePassword=true, and writes an audit row without the password (D-02, D-45)', async () => {
    await seedUser(h.prisma, { role: 'ADMIN', loginId: 'ADM-RST', password: 'Strong#Pass1' });
    const stu = await seedUser(h.prisma, { role: 'STUDENT', loginId: 'STU-RST', password: 'Old#Student1' });

    const adminLogin = await request(h.app).post('/api/v1/auth/login').send({ loginId: 'ADM-RST', password: 'Strong#Pass1' });
    const adminToken: string = adminLogin.body.data.accessToken;

    const stuLogin = await request(h.app).post('/api/v1/auth/login').send({ loginId: 'STU-RST', password: 'Old#Student1' });
    const stuToken: string = stuLogin.body.data.accessToken;

    const resetRes = await request(h.app)
      .post(`/api/v1/admin/users/${stu.id}/reset-password`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ newPassword: 'NewTemp#Pass88' });
    expect(resetRes.status).toBe(200);
    expect(resetRes.body.data.mustChangePassword).toBe(true);

    // Student's active session is immediately revoked
    const stuMe = await request(h.app).get('/api/v1/auth/me').set('Authorization', `Bearer ${stuToken}`);
    expect(stuMe.status).toBe(401);

    // Old password no longer works
    const oldLogin = await request(h.app).post('/api/v1/auth/login').send({ loginId: 'STU-RST', password: 'Old#Student1' });
    expect(oldLogin.status).toBe(401);

    // New password works and forces password change
    const newLogin = await request(h.app).post('/api/v1/auth/login').send({ loginId: 'STU-RST', password: 'NewTemp#Pass88' });
    expect(newLogin.status).toBe(200);
    expect(newLogin.body.data.user.mustChangePassword).toBe(true);

    // Audit row exists and contains neither plaintext password nor hash
    const audit = await h.prisma.auditLog.findFirst({
      where: { action: 'ADMIN_PASSWORD_RESET', entityId: stu.id },
    });
    expect(audit).not.toBeNull();
    expect(JSON.stringify(audit)).not.toContain('NewTemp#Pass88');
    expect(JSON.stringify(audit)).not.toContain('$argon2');
  });

  it('12. Teacher/Student cannot call admin reset (403); Admin cannot reset self via admin endpoint (400); Admin can reset another Admin (D-48)', async () => {
    const adm1 = await seedUser(h.prisma, { role: 'ADMIN', loginId: 'ADM-A1', password: 'Strong#Pass1' });
    const adm2 = await seedUser(h.prisma, { role: 'ADMIN', loginId: 'ADM-A2', password: 'Strong#Pass2' });
    await seedUser(h.prisma, { role: 'TEACHER', loginId: 'TCH-A1', password: 'Strong#Pass3' });
    const stu = await seedUser(h.prisma, { role: 'STUDENT', loginId: 'STU-A1', password: 'Strong#Pass4' });

    const adm1Login = await request(h.app).post('/api/v1/auth/login').send({ loginId: 'ADM-A1', password: 'Strong#Pass1' });
    const tchLogin = await request(h.app).post('/api/v1/auth/login').send({ loginId: 'TCH-A1', password: 'Strong#Pass3' });
    const stuLogin = await request(h.app).post('/api/v1/auth/login').send({ loginId: 'STU-A1', password: 'Strong#Pass4' });

    const rTch = await request(h.app)
      .post(`/api/v1/admin/users/${stu.id}/reset-password`)
      .set('Authorization', `Bearer ${tchLogin.body.data.accessToken}`)
      .send({ newPassword: 'Another#Pass9' });
    expect(rTch.status).toBe(403);

    const rStu = await request(h.app)
      .post(`/api/v1/admin/users/${stu.id}/reset-password`)
      .set('Authorization', `Bearer ${stuLogin.body.data.accessToken}`)
      .send({ newPassword: 'Another#Pass9' });
    expect(rStu.status).toBe(403);

    const rSelf = await request(h.app)
      .post(`/api/v1/admin/users/${adm1.id}/reset-password`)
      .set('Authorization', `Bearer ${adm1Login.body.data.accessToken}`)
      .send({ newPassword: 'Another#Pass9' });
    expect(rSelf.status).toBe(400);
    expect(rSelf.body.code).toBe('CANNOT_TARGET_SELF');

    const rOtherAdmin = await request(h.app)
      .post(`/api/v1/admin/users/${adm2.id}/reset-password`)
      .set('Authorization', `Bearer ${adm1Login.body.data.accessToken}`)
      .send({ newPassword: 'Another#Pass9' });
    expect(rOtherAdmin.status).toBe(200);
  });

  it('13. No API response ever contains passwordHash or plaintext password', async () => {
    await seedUser(h.prisma, { role: 'ADMIN', loginId: 'ADM-SCAN', password: 'Strong#Pass1' });
    const login = await request(h.app).post('/api/v1/auth/login').send({ loginId: 'ADM-SCAN', password: 'Strong#Pass1' });
    const token: string = login.body.data.accessToken;

    const created = await request(h.app)
      .post('/api/v1/admin/users')
      .set('Authorization', `Bearer ${token}`)
      .send({
        role: 'STUDENT',
        loginId: 'STU-SCAN',
        name: 'Scan Student',
        initialPassword: 'Secret#Init99',
      });
    const list = await request(h.app).get('/api/v1/admin/users').set('Authorization', `Bearer ${token}`);
    const detail = await request(h.app)
      .get(`/api/v1/admin/users/${created.body.data.id}`)
      .set('Authorization', `Bearer ${token}`);
    const me = await request(h.app).get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`);

    for (const res of [login, created, list, detail, me]) {
      const serialized = JSON.stringify(res.body);
      expect(serialized).not.toContain('passwordHash');
      expect(serialized).not.toContain('$argon2');
      expect(serialized).not.toContain('Secret#Init99');
      expect(serialized).not.toContain('Strong#Pass1');
    }
  });

  it('14. Status transitions (D-10, D-49): INACTIVE/ARCHIVED revoke sessions, ARCHIVED hidden by default, restorable, ID stays reserved', async () => {
    await seedUser(h.prisma, { role: 'ADMIN', loginId: 'ADM-ST', password: 'Strong#Pass1' });
    const stu = await seedUser(h.prisma, { role: 'STUDENT', loginId: 'STU-ST', password: 'Strong#Pass2' });

    const admLogin = await request(h.app).post('/api/v1/auth/login').send({ loginId: 'ADM-ST', password: 'Strong#Pass1' });
    const admToken: string = admLogin.body.data.accessToken;

    const stuLogin = await request(h.app).post('/api/v1/auth/login').send({ loginId: 'STU-ST', password: 'Strong#Pass2' });
    const stuToken: string = stuLogin.body.data.accessToken;

    // Archive student
    const arch = await request(h.app)
      .patch(`/api/v1/admin/users/${stu.id}/status`)
      .set('Authorization', `Bearer ${admToken}`)
      .send({ status: 'ARCHIVED', reason: 'Batch completed' });
    expect(arch.status).toBe(200);
    expect(arch.body.data.status).toBe('ARCHIVED');

    // Student session revoked
    const stuMe = await request(h.app).get('/api/v1/auth/me').set('Authorization', `Bearer ${stuToken}`);
    expect(stuMe.status).toBe(401);

    // Hidden from default list, visible when ?status=ARCHIVED
    const defaultList = await request(h.app).get('/api/v1/admin/users').set('Authorization', `Bearer ${admToken}`);
    expect(defaultList.body.data.some((u: { id: string }) => u.id === stu.id)).toBe(false);

    const archivedList = await request(h.app)
      .get('/api/v1/admin/users?status=ARCHIVED')
      .set('Authorization', `Bearer ${admToken}`);
    expect(archivedList.body.data.some((u: { id: string }) => u.id === stu.id)).toBe(true);

    // Archived ID cannot be reused by a new account (D-49)
    const reuseId = await request(h.app)
      .post('/api/v1/admin/users')
      .set('Authorization', `Bearer ${admToken}`)
      .send({
        role: 'STUDENT',
        loginId: 'stu-st',
        name: 'Another Student',
        initialPassword: 'Strong#Pass3',
      });
    expect(reuseId.status).toBe(409);
    expect(reuseId.body.code).toBe('LOGIN_ID_TAKEN');

    // Restore from ARCHIVED -> ACTIVE
    const restored = await request(h.app)
      .patch(`/api/v1/admin/users/${stu.id}/status`)
      .set('Authorization', `Bearer ${admToken}`)
      .send({ status: 'ACTIVE' });
    expect(restored.status).toBe(200);
    expect(restored.body.data.status).toBe('ACTIVE');
    expect(restored.body.data.archivedAt).toBeNull();
  });

  it('15. Last-active-admin guard (D-39): cannot deactivate/archive the last active admin, even under concurrent requests', async () => {
    const adm1 = await seedUser(h.prisma, { role: 'ADMIN', loginId: 'ADM-L1', password: 'Strong#Pass1' });
    const adm2 = await seedUser(h.prisma, { role: 'ADMIN', loginId: 'ADM-L2', password: 'Strong#Pass2' });

    const login1 = await request(h.app).post('/api/v1/auth/login').send({ loginId: 'ADM-L1', password: 'Strong#Pass1' });
    const login2 = await request(h.app).post('/api/v1/auth/login').send({ loginId: 'ADM-L2', password: 'Strong#Pass2' });
    const t1: string = login1.body.data.accessToken;
    const t2: string = login2.body.data.accessToken;

    // Two concurrent requests where Admin 1 deactivates Admin 2 AND Admin 2 deactivates Admin 1
    const [r1, r2] = await Promise.all([
      request(h.app)
        .patch(`/api/v1/admin/users/${adm2.id}/status`)
        .set('Authorization', `Bearer ${t1}`)
        .send({ status: 'INACTIVE' }),
      request(h.app)
        .patch(`/api/v1/admin/users/${adm1.id}/status`)
        .set('Authorization', `Bearer ${t2}`)
        .send({ status: 'INACTIVE' }),
    ]);

    const statuses = [r1.status, r2.status].sort();
    expect(statuses[0]).toBe(200);
    // The second request fails with 409 (if authenticated before the first committed) or 401 (if its session was already revoked).
    expect([401, 409]).toContain(statuses[1]);

    const activeCount = await h.prisma.user.count({ where: { role: 'ADMIN', status: 'ACTIVE' } });
    expect(activeCount).toBe(1);

    // Explicit last-active-admin check: create a 3rd admin, deactivate adm2, then attempt to deactivate the remaining active admin -> 409 LAST_ACTIVE_ADMIN
    const survivorId = r1.status === 200 ? adm1.id : adm2.id;
    const survivorLogin = r1.status === 200 ? 'ADM-L1' : 'ADM-L2';
    const survivorPw = r1.status === 200 ? 'Strong#Pass1' : 'Strong#Pass2';
    const adm3 = await seedUser(h.prisma, { role: 'ADMIN', loginId: 'ADM-L3', password: 'Strong#Pass3' });
    const loginSurvivor = await request(h.app).post('/api/v1/auth/login').send({ loginId: survivorLogin, password: survivorPw });

    // Survivor deactivates adm3 (leaving only Survivor active)
    const deact3 = await request(h.app)
      .patch(`/api/v1/admin/users/${adm3.id}/status`)
      .set('Authorization', `Bearer ${loginSurvivor.body.data.accessToken}`)
      .send({ status: 'INACTIVE' });
    expect(deact3.status).toBe(200);

    // Directly test the service guard when only 1 active admin remains
    const { UsersService } = await import('../src/modules/users/users.service.js');
    const svc = new UsersService(h.prisma);
    await expect(
      svc.changeStatus({ type: 'USER', id: adm3.id, loginId: 'ADM-L3' }, survivorId, 'INACTIVE', 'test', {}),
    ).rejects.toMatchObject({ status: 409, code: 'LAST_ACTIVE_ADMIN' });
  });

  it('16. Admin can create another Admin who has equal full access after changing their initial password (D-39)', async () => {
    await seedUser(h.prisma, { role: 'ADMIN', loginId: 'ADM-MAIN', password: 'Strong#Pass1' });
    const loginMain = await request(h.app).post('/api/v1/auth/login').send({ loginId: 'ADM-MAIN', password: 'Strong#Pass1' });

    const createCo = await request(h.app)
      .post('/api/v1/admin/users')
      .set('Authorization', `Bearer ${loginMain.body.data.accessToken}`)
      .send({
        role: 'ADMIN',
        loginId: 'ADM-CO',
        name: 'Co Admin',
        initialPassword: 'Initial#Admin9',
      });
    expect(createCo.status).toBe(201);

    const loginCo = await request(h.app).post('/api/v1/auth/login').send({ loginId: 'ADM-CO', password: 'Initial#Admin9' });
    const coToken: string = loginCo.body.data.accessToken;

    await request(h.app)
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${coToken}`)
      .send({ currentPassword: 'Initial#Admin9', newPassword: 'CoAdmin#Personal8' });

    const listUsers = await request(h.app).get('/api/v1/admin/users').set('Authorization', `Bearer ${coToken}`);
    expect(listUsers.status).toBe(200);
  });

  it('17 & 18. Server CLI commands: admin-bootstrap creates first admin and refuses second run; admin-recover resets admin password and refuses non-admin (D-02, D-03)', async () => {
    const cliEnv = {
      ...process.env,
      DATABASE_URL: TEST_DB_URL,
    };

    // 1. First bootstrap succeeds
    const out1 = execFileSync(
      'npx',
      ['tsx', 'src/scripts/admin-bootstrap.ts', '--login', 'HEAD-ADMIN', '--name', 'Head Admin', '--password', 'Boot#Secret99'],
      { cwd: backendRoot, env: cliEnv, shell: true, encoding: 'utf8' },
    );
    expect(out1).toContain('First admin created');

    // 2. Second bootstrap refuses with non-zero exit
    let secondFailed = false;
    try {
      execFileSync(
        'npx',
        ['tsx', 'src/scripts/admin-bootstrap.ts', '--login', 'SECOND-ADMIN', '--name', 'Second', '--password', 'Boot#Secret88'],
        { cwd: backendRoot, env: cliEnv, shell: true, stdio: 'pipe' },
      );
    } catch {
      secondFailed = true;
    }
    expect(secondFailed).toBe(true);

    // 3. Create a student and verify admin-recover refuses non-admin targets
    await seedUser(h.prisma, { role: 'STUDENT', loginId: 'STU-CLI', password: 'Strong#Pass1' });
    let nonAdminFailed = false;
    try {
      execFileSync(
        'npx',
        ['tsx', 'src/scripts/admin-recover.ts', '--login', 'STU-CLI', '--password', 'Recovered#99'],
        { cwd: backendRoot, env: cliEnv, shell: true, stdio: 'pipe' },
      );
    } catch {
      nonAdminFailed = true;
    }
    expect(nonAdminFailed).toBe(true);

    // 4. Recover HEAD-ADMIN succeeds, revokes sessions, sets mustChangePassword=true, writes audit
    const loginBefore = await request(h.app)
      .post('/api/v1/auth/login')
      .send({ loginId: 'HEAD-ADMIN', password: 'Boot#Secret99' });
    expect(loginBefore.status).toBe(200);

    const outRec = execFileSync(
      'npx',
      ['tsx', 'src/scripts/admin-recover.ts', '--login', 'HEAD-ADMIN', '--password', 'Recovered#Admin77'],
      { cwd: backendRoot, env: cliEnv, shell: true, encoding: 'utf8' },
    );
    expect(outRec).toContain('Admin recovered');

    // Session before recovery is revoked
    const meOld = await request(h.app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${loginBefore.body.data.accessToken}`);
    expect(meOld.status).toBe(401);

    // New password works
    const loginAfter = await request(h.app)
      .post('/api/v1/auth/login')
      .send({ loginId: 'HEAD-ADMIN', password: 'Recovered#Admin77' });
    expect(loginAfter.status).toBe(200);
    expect(loginAfter.body.data.user.mustChangePassword).toBe(true);

    const bootAudit = await h.prisma.auditLog.findFirst({ where: { action: 'ADMIN_BOOTSTRAPPED' } });
    const recAudit = await h.prisma.auditLog.findFirst({ where: { action: 'ADMIN_RECOVERY_CLI' } });
    expect(bootAudit).not.toBeNull();
    expect(recAudit).not.toBeNull();
  });

  it('19. Per-IP failed-login rate limit blocks after threshold; successful logins do not consume points; no account lockout exists (D-46)', async () => {
    const lowIpHarness = await createTestHarness({ LOGIN_IP_MAX_FAILURES: 10, LOGIN_IP_WINDOW_SECONDS: 60 });
    try {
      await lowIpHarness.resetState();
      await seedUser(lowIpHarness.prisma, { role: 'STUDENT', loginId: 'STU-RL', password: 'Strong#Pass1' });

      // 8 failed attempts on the same account do NOT lock the account (account lockout was removed per D-46)
      for (let i = 0; i < 8; i++) {
        const bad = await request(lowIpHarness.app)
          .post('/api/v1/auth/login')
          .send({ loginId: 'STU-RL', password: 'WrongPassword!' });
        expect(bad.status).toBe(401);
      }

      // Valid login still succeeds after 8 failures because only the IP limit (10) exists
      const good = await request(lowIpHarness.app)
        .post('/api/v1/auth/login')
        .send({ loginId: 'STU-RL', password: 'Strong#Pass1' });
      expect(good.status).toBe(200);

      // 2 more failures reach the per-IP limit of 10
      await request(lowIpHarness.app).post('/api/v1/auth/login').send({ loginId: 'STU-RL', password: 'WrongPassword!' });
      await request(lowIpHarness.app).post('/api/v1/auth/login').send({ loginId: 'STU-RL', password: 'WrongPassword!' });

      const rateLimited = await request(lowIpHarness.app)
        .post('/api/v1/auth/login')
        .send({ loginId: 'STU-RL', password: 'Strong#Pass1' });
      expect(rateLimited.status).toBe(429);
      expect(rateLimited.body.code).toBe('RATE_LIMITED');
    } finally {
      await lowIpHarness.cleanup();
    }
  });

  it('20. No public signup, forgot-password or unlock routes exist, and route-registry test verifies every route has an explicit access policy', async () => {
    for (const path of [
      '/api/v1/auth/register',
      '/api/v1/auth/signup',
      '/api/v1/auth/forgot-password',
      '/api/v1/auth/reset-password',
      '/api/v1/admin/users/00000000-0000-0000-0000-000000000000/unlock',
    ]) {
      const res = await request(h.app).post(path).send({});
      expect(res.status).toBe(404);
    }

    const routes = h.app.locals.routes as RouteDef[];
    expect(routes.length).toBeGreaterThan(0);

    const allowedPublic = new Set(['GET /health', 'GET /ready', 'POST /auth/login', 'POST /auth/refresh']);
    for (const r of routes) {
      const key = `${r.method.toUpperCase()} ${r.path}`;
      if (r.access.kind === 'public') {
        expect(allowedPublic.has(key)).toBe(true);
      } else {
        expect(r.access.kind).toBe('auth');
        expect(r.access.roles.length).toBeGreaterThan(0);
        // Calling without a token must return 401
        const samplePath = `/api/v1${r.path.replace(/:[A-Za-z0-9_]+/g, '00000000-0000-0000-0000-000000000000')}`;
        const unauth = await request(h.app)[r.method](samplePath);
        expect(unauth.status).toBe(401);
      }
    }
  });

  it('21. Mass assignment & role escalation are rejected with 400 VALIDATION_ERROR', async () => {
    await seedUser(h.prisma, { role: 'ADMIN', loginId: 'ADM-ESC', password: 'Strong#Pass1' });
    const stu = await seedUser(h.prisma, { role: 'STUDENT', loginId: 'STU-ESC', password: 'Strong#Pass2' });

    const admLogin = await request(h.app).post('/api/v1/auth/login').send({ loginId: 'ADM-ESC', password: 'Strong#Pass1' });
    const admToken: string = admLogin.body.data.accessToken;

    // Attempting to change role or status via PATCH /admin/users/:id -> rejected by .strict()
    const patchRole = await request(h.app)
      .patch(`/api/v1/admin/users/${stu.id}`)
      .set('Authorization', `Bearer ${admToken}`)
      .send({ name: 'Updated', role: 'ADMIN' });
    expect(patchRole.status).toBe(400);
    expect(patchRole.body.code).toBe('VALIDATION_ERROR');

    // Attempting to pass mustChangePassword=false on POST /admin/users -> rejected
    const createExtra = await request(h.app)
      .post('/api/v1/admin/users')
      .set('Authorization', `Bearer ${admToken}`)
      .send({
        role: 'STUDENT',
        loginId: 'STU-EXTRA',
        name: 'Extra',
        initialPassword: 'Strong#Pass3',
        mustChangePassword: false,
      });
    expect(createExtra.status).toBe(400);
  });

  it('22 & 23. Role-level and own-record permissions: Student/Teacher denied on Admin APIs (403); user cannot revoke another user session (404)', async () => {
    await seedUser(h.prisma, { role: 'TEACHER', loginId: 'TCH-PERM', password: 'Strong#Pass1' });
    const stu1 = await seedUser(h.prisma, { role: 'STUDENT', loginId: 'STU-P1', password: 'Strong#Pass2' });
    await seedUser(h.prisma, { role: 'STUDENT', loginId: 'STU-P2', password: 'Strong#Pass3' });

    const tchLogin = await request(h.app).post('/api/v1/auth/login').send({ loginId: 'TCH-PERM', password: 'Strong#Pass1' });
    const s1Login = await request(h.app).post('/api/v1/auth/login').send({ loginId: 'STU-P1', password: 'Strong#Pass2' });
    const s2Login = await request(h.app).post('/api/v1/auth/login').send({ loginId: 'STU-P2', password: 'Strong#Pass3' });

    // Student & Teacher calling Admin endpoints -> 403
    for (const tok of [tchLogin.body.data.accessToken, s1Login.body.data.accessToken]) {
      const rList = await request(h.app).get('/api/v1/admin/users').set('Authorization', `Bearer ${tok}`);
      expect(rList.status).toBe(403);

      const rDetail = await request(h.app)
        .get(`/api/v1/admin/users/${stu1.id}`)
        .set('Authorization', `Bearer ${tok}`);
      expect(rDetail.status).toBe(403);
    }

    // Student 2 tries to revoke Student 1's session -> 404 (cannot see or touch another user's session)
    const s1Sessions = await request(h.app)
      .get('/api/v1/auth/sessions')
      .set('Authorization', `Bearer ${s1Login.body.data.accessToken}`);
    const s1SessionId: string = s1Sessions.body.data[0].id;

    const crossRevoke = await request(h.app)
      .delete(`/api/v1/auth/sessions/${s1SessionId}`)
      .set('Authorization', `Bearer ${s2Login.body.data.accessToken}`);
    expect(crossRevoke.status).toBe(404);
  });

  it('24. Log redaction: login, change-password and reset-password never write passwords or tokens to logs', async () => {
    const markerPw = 'UltraSecret#Marker9182';
    const nextPw = 'SecondSecret#Marker7364';
    await seedUser(h.prisma, { role: 'STUDENT', loginId: 'STU-LOG', password: markerPw, mustChangePassword: true });

    const login = await request(h.app).post('/api/v1/auth/login').send({ loginId: 'STU-LOG', password: markerPw });
    const token: string = login.body.data.accessToken;

    await request(h.app)
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${token}`)
      .send({ currentPassword: markerPw, newPassword: nextPw });

    const combinedLogs = h.logLines.join('\n');
    expect(combinedLogs.length).toBeGreaterThan(0);
    expect(combinedLogs).not.toContain(markerPw);
    expect(combinedLogs).not.toContain(nextPw);
    expect(combinedLogs).not.toContain(token);
  });

  it('25. Environment validation rejects missing or short JWT_ACCESS_SECRET and insecure production cookies', () => {
    expect(() => loadEnv({ NODE_ENV: 'development' })).toThrow(/DATABASE_URL/);
    expect(() =>
      loadEnv({
        NODE_ENV: 'development',
        DATABASE_URL: TEST_DB_URL,
        REDIS_URL: 'redis://localhost:6380/0',
        JWT_ACCESS_SECRET: 'too-short',
        CLIENT_ORIGIN: 'http://localhost:5173',
      }),
    ).toThrow(/JWT_ACCESS_SECRET/);
    expect(() =>
      loadEnv({
        NODE_ENV: 'production',
        DATABASE_URL: TEST_DB_URL,
        REDIS_URL: 'redis://localhost:6380/0',
        JWT_ACCESS_SECRET: TEST_JWT_SECRET,
        CLIENT_ORIGIN: 'https://app.example.com',
        COOKIE_SECURE: 'false',
      }),
    ).toThrow(/COOKIE_SECURE/);
  });

  it('26. AuditLog table trigger blocks UPDATE and DELETE at the database level', async () => {
    await seedUser(h.prisma, { role: 'STUDENT', loginId: 'STU-AUD', password: 'Strong#Pass1' });
    await request(h.app).post('/api/v1/auth/login').send({ loginId: 'STU-AUD', password: 'Strong#Pass1' });

    const row = await h.prisma.auditLog.findFirstOrThrow();
    await expect(
      h.prisma.auditLog.update({ where: { id: row.id }, data: { action: 'TAMPERED' } }),
    ).rejects.toThrow(/append-only/);
    await expect(h.prisma.auditLog.delete({ where: { id: row.id } })).rejects.toThrow(/append-only/);
  });
});
