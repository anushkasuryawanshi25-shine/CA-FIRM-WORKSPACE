import { describe, it, expect, vi, afterEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { prisma } from '../../src/config/prisma.js';
import { env } from '../../src/config/env.js';

describe('Health & Foundation Endpoints', () => {
  const app = createApp();
  const originalHasDatabaseUrl = env.hasDatabaseUrl;

  afterEach(() => {
    env.hasDatabaseUrl = originalHasDatabaseUrl;
    vi.restoreAllMocks();
  });

  it('GET /api/v1/health returns liveness status 200', async () => {
    const res = await request(app).get('/api/v1/health');

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.status).toBe('ok');
    expect(res.body.data.service).toBe('ca-firm-server');
    expect(typeof res.body.data.uptimeSeconds).toBe('number');
  });

  it('GET /api/v1/unknown returns structured 404 JSON error', async () => {
    const res = await request(app).get('/api/v1/non-existent-route');

    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('ROUTE_NOT_FOUND');
  });

  it('GET /api/v1/health/ready returns 503 when DATABASE_URL is not configured', async () => {
    env.hasDatabaseUrl = false;

    const res = await request(app).get('/api/v1/health/ready');

    expect(res.status).toBe(503);
    expect(res.body.success).toBe(false);
    expect(res.body.data.ready).toBe(false);
    expect(res.body.data.database).toBe('unconfigured');
    expect(res.body.error.code).toBe('DATABASE_UNAVAILABLE');
  });

  it('GET /api/v1/health/ready returns 200 when database query succeeds', async () => {
    env.hasDatabaseUrl = true;
    vi.spyOn(prisma, '$queryRaw').mockResolvedValueOnce([{ 1: 1 }]);

    const res = await request(app).get('/api/v1/health/ready');

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.ready).toBe(true);
    expect(res.body.data.database).toBe('connected');
  });

  it('GET /api/v1/health/ready returns 503 and redacts MySQL URI credentials on failure', async () => {
    env.hasDatabaseUrl = true;
    vi.spyOn(prisma, '$queryRaw').mockRejectedValueOnce(
      new Error('Access denied for mysql://ca_user:supersecret@127.0.0.1:3306/ca_firm_workspace')
    );

    const res = await request(app).get('/api/v1/health/ready');

    expect(res.status).toBe(503);
    expect(res.body.success).toBe(false);
    expect(res.body.data.ready).toBe(false);
    expect(res.body.data.database).toBe('disconnected');
    expect(res.body.data.message).not.toContain('supersecret');
    expect(res.body.data.message).toContain('mysql://***@127.0.0.1:3306/ca_firm_workspace');
    expect(res.body.error.code).toBe('DATABASE_UNAVAILABLE');
  });
});
