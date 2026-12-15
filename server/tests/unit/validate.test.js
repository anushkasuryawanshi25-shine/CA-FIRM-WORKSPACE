import { describe, it, expect } from 'vitest';
import { z } from 'zod';
import request from 'supertest';
import express from 'express';
import { validate } from '../../src/middleware/validate.js';
import { errorHandler } from '../../src/middleware/errorHandler.js';

describe('Validation Middleware', () => {
  const testApp = express();
  testApp.use(express.json());
  testApp.post(
    '/test/:id',
    validate({
      params: z.object({ id: z.string().uuid() }),
      body: z.object({ name: z.string().min(2) }),
    }),
    (req, res) => res.json({ success: true, id: req.params.id, name: req.body.name })
  );
  testApp.use(errorHandler);

  it('passes valid params and body', async () => {
    const validUuid = '11111111-1111-4111-8111-111111111111';
    const res = await request(testApp).post(`/test/${validUuid}`).send({ name: 'CA Firm' });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.name).toBe('CA Firm');
  });

  it('returns 400 VALIDATION_ERROR with field details on invalid input', async () => {
    const res = await request(testApp).post('/test/not-a-uuid').send({ name: 'A' });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details.length).toBe(2);
  });
});
