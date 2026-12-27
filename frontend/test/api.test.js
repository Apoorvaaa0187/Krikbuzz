import test from 'node:test';
import assert from 'node:assert/strict';
import { apiUrl, webSocketUrl } from '../src/api.js';

test('local API paths stay same-origin for the Vite proxy', () => {
  assert.equal(apiUrl('/api/matches'), '/api/matches');
});

test('WebSocket URLs use ws locally and wss for a secure backend origin', () => {
  assert.equal(webSocketUrl('/ws?matchId=demo&since=7', 'http://localhost:5173'), 'ws://localhost:5173/ws?matchId=demo&since=7');
  assert.equal(webSocketUrl('/ws?matchId=demo&since=7', 'https://frontend.example'), 'wss://frontend.example/ws?matchId=demo&since=7');
});
