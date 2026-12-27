import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import app from '../src/app.js';
import User from '../src/models/User.js';

process.env.JWT_SECRET = 'integration-test-secret-that-is-long-enough';
process.env.MONGOMS_DOWNLOAD_DIR = fileURLToPath(new URL('../.cache/mongodb-binaries/', import.meta.url));
process.env.MONGOMS_VERSION = '7.0.5';

let mongoServer;
let server;
let baseUrl;

before(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

beforeEach(async () => {
  await User.deleteMany({});
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  await mongoose.disconnect();
  if (mongoServer) await mongoServer.stop();
});

async function request(path, { method = 'GET', body, token } = {}) {
  const headers = {};
  if (body) headers['content-type'] = 'application/json';
  if (token) headers.authorization = `Bearer ${token}`;
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  return { response, data: await response.json() };
}

const fanInput = {
  name: 'Asha Fan',
  email: 'asha@example.com',
  password: 'secure-pass-123',
};

test('signup stores a password hash and always assigns the fan role', async () => {
  const { response, data } = await request('/api/auth/signup', {
    method: 'POST',
    body: { ...fanInput, role: 'admin' },
  });

  assert.equal(response.status, 201);
  assert.ok(data.token);
  assert.equal(data.user.email, fanInput.email);
  assert.equal(data.user.role, 'fan');
  assert.equal(Object.hasOwn(data.user, 'password'), false);
  const storedUser = await User.findOne({ email: fanInput.email }).select('+password');
  assert.notEqual(storedUser.password, fanInput.password);
});

test('duplicate signup returns 409', async () => {
  await request('/api/auth/signup', { method: 'POST', body: fanInput });
  const { response } = await request('/api/auth/signup', { method: 'POST', body: fanInput });
  assert.equal(response.status, 409);
});

test('login returns a token for correct credentials and rejects a wrong password', async () => {
  await request('/api/auth/signup', { method: 'POST', body: fanInput });
  const success = await request('/api/auth/login', {
    method: 'POST',
    body: { email: fanInput.email, password: fanInput.password },
  });
  assert.equal(success.response.status, 200);
  assert.ok(success.data.token);
  assert.equal(Object.hasOwn(success.data.user, 'password'), false);

  const failure = await request('/api/auth/login', {
    method: 'POST',
    body: { email: fanInput.email, password: 'incorrect-password' },
  });
  assert.equal(failure.response.status, 401);
});

test('GET /api/auth/me returns the public user for a valid token', async () => {
  const signup = await request('/api/auth/signup', { method: 'POST', body: fanInput });
  const currentUser = await request('/api/auth/me', { token: signup.data.token });
  assert.equal(currentUser.response.status, 200);
  assert.deepEqual(currentUser.data.user, signup.data.user);
});

test('missing and invalid JWTs are rejected with 401', async () => {
  const missing = await request('/api/auth/me');
  assert.equal(missing.response.status, 401);

  const invalid = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { authorization: 'Bearer definitely-not-a-jwt' },
  });
  assert.equal(invalid.status, 401);
});

test('API CORS allows the configured local frontend and rejects unknown origins', async () => {
  const allowed = await fetch(`${baseUrl}/api/health`, { headers: { origin: 'http://localhost:5173' } });
  assert.equal(allowed.status, 200);
  assert.equal(allowed.headers.get('access-control-allow-origin'), 'http://localhost:5173');

  const rejected = await fetch(`${baseUrl}/api/health`, { headers: { origin: 'https://unlisted.example' } });
  assert.equal(rejected.status, 403);
  assert.equal(rejected.headers.get('access-control-allow-origin'), null);
});

test('a fan cannot access the admin route', async () => {
  const signup = await request('/api/auth/signup', { method: 'POST', body: fanInput });
  const admin = await request('/api/admin', { token: signup.data.token });
  assert.equal(admin.response.status, 403);
});

test('health endpoint still returns the exact liveness response', async () => {
  const { response, data } = await request('/api/health');
  assert.equal(response.status, 200);
  assert.deepEqual(data, { status: 'ok' });
});

test('signup validates input', async () => {
  const { response } = await request('/api/auth/signup', {
    method: 'POST',
    body: { name: '', email: 'not-an-email', password: 'short' },
  });
  assert.equal(response.status, 400);
});
