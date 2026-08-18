import type { Express } from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { UNKNOWN_ID, createUser, freshApp } from './helpers';

let app: Express;
beforeEach(async () => {
  app = await freshApp();
});

describe('POST /users', () => {
  it('creates a user and applies defaults', async () => {
    const res = await createUser(app, { email: 'ada@example.com', name: 'Ada Lovelace' });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      email: 'ada@example.com',
      name: 'Ada Lovelace',
      status: 'active',
      phone: null,
      address: null,
      city: null,
      country: null,
      date_of_birth: null,
      bio: null,
    });
    expect(res.body.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(res.body.created_at).toBeTruthy();
  });

  it('creates a user with the full profile in one call', async () => {
    const res = await createUser(app, {
      email: 'ada@example.com',
      name: 'Ada Lovelace',
      status: 'suspended',
      phone: '+61 400 000 000',
      address: '1 Collins St',
      city: 'Melbourne',
      country: 'Australia',
      date_of_birth: '1990-05-17',
      bio: 'Engineer.',
    });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      status: 'suspended',
      phone: '+61 400 000 000',
      address: '1 Collins St',
      city: 'Melbourne',
      country: 'Australia',
      date_of_birth: '1990-05-17',
      bio: 'Engineer.',
    });
  });

  it('normalises email casing and trims whitespace', async () => {
    const res = await createUser(app, { email: '  ADA@Example.COM ', name: '  Ada  ', city: '  Melbourne  ' });
    expect(res.body).toMatchObject({ email: 'ada@example.com', name: 'Ada', city: 'Melbourne' });
  });

  it('rejects a duplicate email with 409', async () => {
    await createUser(app, { email: 'dup@example.com' });
    const res = await createUser(app, { email: 'dup@example.com' });

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('email already registered');
  });

  it('treats a differently-cased duplicate email as a conflict', async () => {
    await createUser(app, { email: 'dup@example.com' });
    expect((await createUser(app, { email: 'DUP@EXAMPLE.COM' })).status).toBe(409);
  });

  it.each([
    ['missing email', { name: 'Ada' }],
    ['missing name', { email: 'ada@example.com' }],
    ['malformed email', { email: 'not-an-email', name: 'Ada' }],
    ['empty name', { email: 'ada@example.com', name: '   ' }],
    ['name too long', { email: 'ada@example.com', name: 'x'.repeat(121) }],
    ['unknown status', { email: 'ada@example.com', name: 'Ada', status: 'deleted' }],
    ['invalid phone', { email: 'ada@example.com', name: 'Ada', phone: 'call-me' }],
    ['invalid date_of_birth', { email: 'ada@example.com', name: 'Ada', date_of_birth: '17-05-1990' }],
    ['bio too long', { email: 'ada@example.com', name: 'Ada', bio: 'x'.repeat(2001) }],
    ['unknown field', { email: 'ada@example.com', name: 'Ada', role: 'admin' }],
  ])('rejects %s with 400', async (_label, body) => {
    const res = await request(app).post('/users').send(body);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('validation failed');
    expect(res.body.details.length).toBeGreaterThan(0);
  });

  it('rejects malformed JSON with 400', async () => {
    const res = await request(app).post('/users').set('Content-Type', 'application/json').send('{oops');
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('invalid JSON body');
  });
});

describe('GET /users', () => {
  beforeEach(async () => {
    await createUser(app, { email: 'ada@example.com', name: 'Ada Lovelace', status: 'active', city: 'Melbourne' });
    await createUser(app, {
      email: 'grace@example.com',
      name: 'Grace Hopper',
      status: 'suspended',
      city: 'Sydney',
      country: 'Australia',
    });
    await createUser(app, { email: 'alan@example.com', name: 'Alan Turing', status: 'active' });
  });

  it('lists everything with pagination metadata', async () => {
    const res = await request(app).get('/users');
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(3);
    expect(res.body).toMatchObject({ total: 3, limit: 20, offset: 0 });
  });

  it('returns profile fields inline', async () => {
    const res = await request(app).get('/users?email=ada@example.com');
    expect(res.body.data[0]).toMatchObject({ city: 'Melbourne', country: null });
  });

  it('filters by status', async () => {
    const res = await request(app).get('/users?status=active');
    expect(res.body.total).toBe(2);
    expect(res.body.data.every((u: { status: string }) => u.status === 'active')).toBe(true);
  });

  it('filters by exact email, case-insensitively', async () => {
    const res = await request(app).get('/users?email=GRACE@example.com');
    expect(res.body.data.map((u: { name: string }) => u.name)).toEqual(['Grace Hopper']);
  });

  it('filters by city and country', async () => {
    expect((await request(app).get('/users?city=melbourne')).body.total).toBe(1);
    expect((await request(app).get('/users?country=australia')).body.total).toBe(1);
    expect((await request(app).get('/users?city=perth')).body.total).toBe(0);
  });

  it('searches name and email case-insensitively', async () => {
    expect((await request(app).get('/users?q=LOVE')).body.total).toBe(1); // matches "Ada Lovelace"
    expect((await request(app).get('/users?q=hopper')).body.total).toBe(1);
    expect((await request(app).get('/users?q=GRACE@')).body.total).toBe(1); // matches on email
    expect((await request(app).get('/users?q=example.com')).body.total).toBe(3);
  });

  it('combines filters with AND', async () => {
    const res = await request(app).get('/users?q=a&status=suspended');
    expect(res.body.data.map((u: { name: string }) => u.name)).toEqual(['Grace Hopper']);
  });

  it('filters by created_at range', async () => {
    expect((await request(app).get('/users?created_after=2000-01-01T00:00:00.000Z')).body.total).toBe(3);
    expect((await request(app).get('/users?created_before=2000-01-01T00:00:00.000Z')).body.total).toBe(0);
  });

  it('sorts by an allowed column', async () => {
    const res = await request(app).get('/users?sort=name&order=asc');
    expect(res.body.data.map((u: { name: string }) => u.name)).toEqual(['Ada Lovelace', 'Alan Turing', 'Grace Hopper']);
  });

  it('paginates while reporting the unpaginated total', async () => {
    const res = await request(app).get('/users?sort=name&order=asc&limit=2&offset=1');
    expect(res.body.data.map((u: { name: string }) => u.name)).toEqual(['Alan Turing', 'Grace Hopper']);
    expect(res.body).toMatchObject({ total: 3, limit: 2, offset: 1 });
  });

  it('returns an empty page when nothing matches', async () => {
    const res = await request(app).get('/users?q=nobody-by-that-name');
    expect(res.body).toMatchObject({ data: [], total: 0 });
  });

  it.each([
    'status=nope',
    'limit=0',
    'limit=101',
    'offset=-1',
    'sort=id; DROP TABLE users',
    'order=sideways',
    'bogus=1',
  ])('rejects ?%s with 400', async (qs) => {
    expect((await request(app).get(`/users?${qs}`)).status).toBe(400);
  });

  it('leaves the table intact after a sort-injection attempt', async () => {
    await request(app).get('/users?sort=name;DROP TABLE users');
    expect((await request(app).get('/users')).body.total).toBe(3);
  });
});

describe('GET /users/:id', () => {
  it('returns the user', async () => {
    const created = await createUser(app, { city: 'Melbourne' });
    const res = await request(app).get(`/users/${created.body.id}`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual(created.body);
  });

  it('404s for an unknown id', async () => {
    const res = await request(app).get(`/users/${UNKNOWN_ID}`);
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('user not found');
  });

  it('400s for a malformed id', async () => {
    expect((await request(app).get('/users/not-a-uuid')).status).toBe(400);
  });
});

describe('PATCH /users/:id', () => {
  it('updates a single field and leaves the rest alone', async () => {
    const created = await createUser(app, { email: 'ada@example.com', name: 'Ada', city: 'Melbourne' });
    const res = await request(app).patch(`/users/${created.body.id}`).send({ status: 'inactive' });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'inactive', email: 'ada@example.com', name: 'Ada', city: 'Melbourne' });
    expect(res.body.created_at).toBe(created.body.created_at);
  });

  it('updates account and profile fields in one call', async () => {
    const created = await createUser(app);
    const res = await request(app).patch(`/users/${created.body.id}`).send({
      name: 'Renamed',
      email: 'renamed@example.com',
      city: 'Sydney',
      date_of_birth: '1990-05-17',
    });

    expect(res.body).toMatchObject({
      name: 'Renamed',
      email: 'renamed@example.com',
      city: 'Sydney',
      date_of_birth: '1990-05-17',
    });
  });

  it('clears nullable profile fields when sent null', async () => {
    const created = await createUser(app, { city: 'Melbourne', bio: 'Engineer.', phone: '+61400000000' });
    const res = await request(app).patch(`/users/${created.body.id}`).send({ bio: null, phone: null });

    expect(res.body).toMatchObject({ bio: null, phone: null, city: 'Melbourne' });
  });

  it('allows re-sending the same email', async () => {
    const created = await createUser(app, { email: 'same@example.com' });
    expect((await request(app).patch(`/users/${created.body.id}`).send({ email: 'same@example.com' })).status).toBe(200);
  });

  it("409s when taking another user's email", async () => {
    await createUser(app, { email: 'taken@example.com' });
    const created = await createUser(app, { email: 'mine@example.com' });

    const res = await request(app).patch(`/users/${created.body.id}`).send({ email: 'taken@example.com' });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('email already registered');
  });

  it('persists the change', async () => {
    const created = await createUser(app);
    await request(app).patch(`/users/${created.body.id}`).send({ name: 'Persisted' });

    expect((await request(app).get(`/users/${created.body.id}`)).body.name).toBe('Persisted');
  });

  it.each([
    ['an empty body', {}],
    ['an unknown field', { role: 'admin' }],
    ['a null name', { name: null }],
    ['an invalid status', { status: 'deleted' }],
    ['a malformed email', { email: 'nope' }],
    ['an invalid phone', { phone: 'call-me' }],
    ['an invalid date_of_birth', { date_of_birth: 'yesterday' }],
  ])('rejects %s with 400', async (_label, body) => {
    const created = await createUser(app);
    expect((await request(app).patch(`/users/${created.body.id}`).send(body)).status).toBe(400);
  });

  it('404s for an unknown id', async () => {
    expect((await request(app).patch(`/users/${UNKNOWN_ID}`).send({ name: 'Ghost' })).status).toBe(404);
  });

  it('400s for a malformed id', async () => {
    expect((await request(app).patch('/users/not-a-uuid').send({ name: 'X' })).status).toBe(400);
  });
});

describe('DELETE /users/:id', () => {
  it('deletes the user and returns an empty 204', async () => {
    const created = await createUser(app);
    const res = await request(app).delete(`/users/${created.body.id}`);

    expect(res.status).toBe(204);
    expect(res.text).toBe('');
    expect((await request(app).get(`/users/${created.body.id}`)).status).toBe(404);
  });

  it('deletes a user that has profile fields filled in', async () => {
    const created = await createUser(app, { city: 'Melbourne', phone: '+61400000000', bio: 'Engineer.' });
    expect((await request(app).delete(`/users/${created.body.id}`)).status).toBe(204);
  });

  it('removes it from the list', async () => {
    const created = await createUser(app);
    await createUser(app);
    await request(app).delete(`/users/${created.body.id}`);

    const res = await request(app).get('/users');
    expect(res.body.total).toBe(1);
    expect(res.body.data.map((u: { id: string }) => u.id)).not.toContain(created.body.id);
  });

  it('frees the email for re-use', async () => {
    const created = await createUser(app, { email: 'recycled@example.com' });
    await request(app).delete(`/users/${created.body.id}`);

    expect((await createUser(app, { email: 'recycled@example.com' })).status).toBe(201);
  });

  it('404s on the second delete', async () => {
    const created = await createUser(app);
    await request(app).delete(`/users/${created.body.id}`);
    expect((await request(app).delete(`/users/${created.body.id}`)).status).toBe(404);
  });

  it('404s for an unknown id', async () => {
    expect((await request(app).delete(`/users/${UNKNOWN_ID}`)).status).toBe(404);
  });

  it('400s for a malformed id', async () => {
    expect((await request(app).delete('/users/nope')).status).toBe(400);
  });

  it('404s on the collection route', async () => {
    expect((await request(app).delete('/users')).status).toBe(404);
  });
});

describe('service endpoints', () => {
  it('reports health', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('serves the OpenAPI document', async () => {
    const res = await request(app).get('/openapi.json');
    expect(res.status).toBe(200);
    expect(res.body.openapi).toBe('3.0.3');
    expect(Object.keys(res.body.paths)).toEqual(expect.arrayContaining(['/users', '/users/{id}']));
    expect(res.body.components.schemas.User.properties).toHaveProperty('city');
  });

  it('404s unknown routes', async () => {
    const res = await request(app).get('/nope');
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('not found');
  });
});
