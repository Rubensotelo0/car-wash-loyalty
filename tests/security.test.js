import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register(
  `data:text/javascript,${encodeURIComponent(`
    export async function resolve(specifier, context, nextResolve) {
      if (specifier === 'next/server') {
        return nextResolve('next/server.js', context);
      }
      return nextResolve(specifier, context);
    }
  `)}`
);

import {
  hashPassword,
  verifyPassword,
  signSession,
  verifySession,
  requireOperator,
  SESSION_COOKIE_NAME,
} from '../lib/operatorAuth.js';

const { POST: generarCodigoPOST } = await import('../app/api/generar-codigo/route.js');
const { POST: anularCodigoPOST } = await import('../app/api/anular-codigo/route.js');
const { POST: sumarSelloPOST } = await import('../app/api/sumar-sello/route.js');
const { POST: deshacerSelloPOST } = await import('../app/api/deshacer-sello/route.js');
const { POST: canjearPremioPOST } = await import('../app/api/canjear-premio/route.js');

const TEST_SECRET = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

describe('operatorAuth: hashing de contraseñas (scrypt)', () => {
  it('genera hashes distintos por salt y verifica contraseña correcta', () => {
    const h1 = hashPassword('ClaveSegura2026!');
    const h2 = hashPassword('ClaveSegura2026!');

    assert.ok(h1.startsWith('scrypt$'));
    assert.notEqual(h1, h2);
    assert.equal(verifyPassword('ClaveSegura2026!', h1), true);
    assert.equal(verifyPassword('ClaveSegura2026!', h2), true);
  });

  it('rechaza contraseñas incorrectas o hashes malformados', () => {
    const h = hashPassword('MiClave123');
    assert.equal(verifyPassword('OtraClave', h), false);
    assert.equal(verifyPassword('', h), false);
    assert.equal(verifyPassword('MiClave123', ''), false);
    assert.equal(verifyPassword('MiClave123', 'texto-plano'), false);
    assert.equal(verifyPassword('MiClave123', 'scrypt$saltinvalido$deadbeef'), false);
  });
});

describe('operatorAuth: firma y verificación de sesiones HMAC-SHA256', () => {
  let previousSecret;

  beforeEach(() => {
    previousSecret = process.env.OPERATOR_SESSION_SECRET;
    process.env.OPERATOR_SESSION_SECRET = TEST_SECRET;
  });

  afterEach(() => {
    if (previousSecret === undefined) {
      delete process.env.OPERATOR_SESSION_SECRET;
    } else {
      process.env.OPERATOR_SESSION_SECRET = previousSecret;
    }
  });

  it('firma y verifica un payload válido', () => {
    const token = signSession({ id: 'op-1', phone: '5512345678', name: 'Ana' });
    const verified = verifySession(token);

    assert.ok(verified);
    assert.equal(verified.id, 'op-1');
    assert.equal(verified.phone, '5512345678');
    assert.equal(verified.name, 'Ana');
    assert.equal(typeof verified.exp, 'number');
  });

  it('detecta manipulación (tampering) del payload o firma', () => {
    const token = signSession({ id: 'op-1', phone: '5512345678', name: 'Ana' });
    const [payloadB64, sigB64] = token.split('.');

    const tamperedPayload = Buffer.from(
      JSON.stringify({
        id: 'op-999',
        phone: '5599999999',
        name: 'Admin',
        exp: Math.floor(Date.now() / 1000) + 3600,
      }),
      'utf8'
    ).toString('base64url');

    assert.equal(verifySession(`${tamperedPayload}.${sigB64}`), null);
    assert.equal(verifySession(`${payloadB64}.firma_falsa`), null);
    assert.equal(verifySession('sin-punto'), null);
  });

  it('rechaza tokens expirados', () => {
    const expiredToken = signSession({
      id: 'op-1',
      phone: '5512345678',
      name: 'Ana',
      exp: Math.floor(Date.now() / 1000) - 10,
    });
    assert.equal(verifySession(expiredToken), null);
  });

  it('falla de forma segura si falta OPERATOR_SESSION_SECRET', () => {
    const token = signSession({ id: 'op-1', phone: '5512345678', name: 'Ana' });
    delete process.env.OPERATOR_SESSION_SECRET;

    assert.throws(() => signSession({ id: 'op-1', phone: '5512345678' }));
    assert.equal(verifySession(token), null);
    assert.equal(
      requireOperator(
        new Request('http://localhost/api/generar-codigo', {
          headers: { cookie: `${SESSION_COOKIE_NAME}=${token}` },
        })
      ),
      null
    );
  });
});

describe('Endpoints administrativos: rechazo HTTP 401 sin sesión válida', () => {
  let previousSecret;

  beforeEach(() => {
    previousSecret = process.env.OPERATOR_SESSION_SECRET;
    process.env.OPERATOR_SESSION_SECRET = TEST_SECRET;
  });

  afterEach(() => {
    if (previousSecret === undefined) {
      delete process.env.OPERATOR_SESSION_SECRET;
    } else {
      process.env.OPERATOR_SESSION_SECRET = previousSecret;
    }
  });

  const endpoints = [
    { name: 'POST /api/generar-codigo', handler: generarCodigoPOST, body: {} },
    { name: 'POST /api/anular-codigo', handler: anularCodigoPOST, body: { token: 'ABCD-1234' } },
    { name: 'POST /api/sumar-sello', handler: sumarSelloPOST, body: { phone: '5512345678', plate: 'JETTA' } },
    { name: 'POST /api/deshacer-sello', handler: deshacerSelloPOST, body: { phone: '5512345678', plate: 'JETTA' } },
    { name: 'POST /api/canjear-premio', handler: canjearPremioPOST, body: { phone: '5512345678', plate: 'JETTA' } },
  ];

  for (const { name, handler, body } of endpoints) {
    it(`${name} responde 401 cuando no hay cookie`, async () => {
      const req = new Request('http://localhost/api/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      const res = await handler(req);
      assert.equal(res.status, 401);
      const data = await res.json();
      assert.equal(data.ok, false);
    });

    it(`${name} responde 401 cuando la cookie es inválida o expirada`, async () => {
      const expiredToken = signSession({
        id: 'op-1',
        phone: '5512345678',
        exp: Math.floor(Date.now() / 1000) - 60,
      });

      const req = new Request('http://localhost/api/test', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          cookie: `${SESSION_COOKIE_NAME}=${expiredToken}`,
        },
        body: JSON.stringify(body),
      });

      const res = await handler(req);
      assert.equal(res.status, 401);
      const data = await res.json();
      assert.equal(data.ok, false);
    });
  }
});
