import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clientAddress, createLimiter, trustProxyHeader } from './limit.mjs';

test('only the configured proxy header is a client address', () => {
  const req = {
    headers: {
      'cf-connecting-ip': '203.0.113.8',
      'fly-client-ip': '203.0.113.9',
      'x-real-ip': '203.0.113.7'
    },
    socket: { remoteAddress: '10.0.0.4' }
  };
  assert.equal(trustProxyHeader('none'), '');
  assert.equal(trustProxyHeader('X-Forwarded-For'), '');
  assert.equal(trustProxyHeader('cf-connecting-ip'), 'cf-connecting-ip');
  assert.equal(clientAddress(req, 'none'), '10.0.0.4');
  assert.equal(clientAddress(req, 'cf-connecting-ip'), '203.0.113.8');
  assert.equal(clientAddress(req, 'fly-client-ip'), '203.0.113.9');
  assert.equal(clientAddress(req, 'x-real-ip'), '10.0.0.4');
  assert.equal(clientAddress({ headers: { 'cf-connecting-ip': 'not-an-ip' }, socket: { remoteAddress: '10.0.0.4' } }, 'cf-connecting-ip'), '10.0.0.4');
});

test('the limiter map has a hard cap', () => {
  const hit = createLimiter({ windowMs: 60_000, readLimit: 10, writeLimit: 10, maxKeys: 2 });
  assert.equal(hit('203.0.113.1', 'read').ok, true);
  assert.equal(hit('203.0.113.2', 'read').ok, true);
  const blocked = hit('203.0.113.3', 'read');
  assert.equal(blocked.ok, false);
  assert.equal(hit('203.0.113.1', 'read').ok, true);
});
