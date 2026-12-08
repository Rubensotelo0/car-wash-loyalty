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
  SESSION_COOKIE_NAME,
} from '../lib/operatorAuth.js';

const { POST: agregarCarroPOST } = await import('../app/api/agregar-carro/route.js');
const { POST: validarCodigoPOST } = await import('../app/api/validar-codigo/route.js');
const { POST: generarCodigoPOST } = await import('../app/api/generar-codigo/route.js');
const { POST: anularCodigoPOST } = await import('../app/api/anular-codigo/route.js');
const { POST: sumarSelloPOST } = await import('../app/api/sumar-sello/route.js');
const { POST: deshacerSelloPOST } = await import('../app/api/deshacer-sello/route.js');
const { POST: canjearPremioPOST } = await import('../app/api/canjear-premio/route.js');

const TEST_SECRET = 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90';
const TEST_SUPABASE_URL = 'https://test-immutability.supabase.co';
const TEST_SERVICE_KEY = 'test-service-role-key-for-immutability-tests';

/**
 * Simulador en memoria de PostgREST / PostgreSQL (Supabase) que intercepta `fetch`,
 * respeta headers `Prefer` (ignore-duplicates vs merge-duplicates), filtros `eq.`,
 * bloqueo de fila `FOR UPDATE` en RPCs y registra toda mutación para aserciones.
 */
function createSupabaseMemoryHarness() {
  const customers = new Map();
  const codes = new Map();
  const mutations = [];
  const locks = new Map();

  const customerKey = (phone, plate) => `${phone}::${plate}`;

  async function withRowLock(key, fn) {
    const prev = locks.get(key) || Promise.resolve();
    let release;
    const current = new Promise((resolve) => {
      release = resolve;
    });
    locks.set(key, prev.then(() => current));
    await prev;
    try {
      return await fn();
    } finally {
      release();
    }
  }

  function snapshot() {
    return JSON.stringify({
      customers: [...customers.entries()].sort(([a], [b]) => a.localeCompare(b)),
      codes: [...codes.entries()].sort(([a], [b]) => a.localeCompare(b)),
    });
  }

  function parseEqFilters(searchParams) {
    const filters = {};
    for (const [k, v] of searchParams.entries()) {
      if (v.startsWith('eq.')) {
        filters[k] = v.slice(3);
      }
    }
    return filters;
  }

  function jsonResponse(body, status = 200) {
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  async function fakeFetch(input, init = {}) {
    const urlStr = typeof input === 'string' ? input : input.url;
    const url = new URL(urlStr);
    const method = (init.method || 'GET').toUpperCase();
    const headers = new Headers(init.headers || {});
    const prefer = headers.get('prefer') || '';
    const accept = headers.get('accept') || '';
    const rawBody = init.body ? String(init.body) : '';
    const body = rawBody ? JSON.parse(rawBody) : null;

    // 1. RPCs atómicas
    if (url.pathname === '/rest/v1/rpc/validar_y_consumir_codigo' && method === 'POST') {
      const vToken = String(body.p_token || '').trim().toUpperCase();
      const vPhone = String(body.p_phone || '').replace(/\D/g, '');
      const vPlate = String(body.p_plate || '').trim().toUpperCase();
      const ttlMs = Number(body.p_ttl_ms ?? 90000);
      const maxStamps = Number(body.p_max_stamps ?? 5);

      return withRowLock(`code:${vToken}`, async () => {
        // Cede un microtask dentro del lock para comprobar serialización real ante Promise.all
        await Promise.resolve();

        if (!vToken || vPhone.length < 10 || !vPlate) {
          return jsonResponse({
            ok: false,
            error_code: 'INVALID_INPUT',
            error: 'Faltan datos válidos',
          });
        }

        const code = codes.get(vToken);
        if (!code) {
          return jsonResponse({
            ok: false,
            error_code: 'NOT_FOUND',
            error: 'Código inválido o no encontrado',
          });
        }

        if (code.used) {
          return jsonResponse({
            ok: false,
            error_code: 'ALREADY_USED',
            error: 'Este código ya fue usado',
          });
        }

        const ageMs = Date.now() - new Date(code.created_at).getTime();
        if (ageMs > ttlMs) {
          return jsonResponse({
            ok: false,
            error_code: 'EXPIRED',
            error: 'Código vencido (expiró tras 90s)',
          });
        }

        const cKey = customerKey(vPhone, vPlate);
        const existing = customers.get(cKey);
        const nextStamps = Math.min((existing ? existing.stamps : 0) + 1, maxStamps);

        customers.set(cKey, {
          phone: vPhone,
          plate: vPlate,
          stamps: nextStamps,
          created_at: existing?.created_at || new Date().toISOString(),
        });
        mutations.push({ table: 'customers', op: 'upsert', key: cKey, stamps: nextStamps });

        codes.set(vToken, {
          ...code,
          used: true,
          used_by: vPhone,
          used_by_plate: vPlate,
        });
        mutations.push({ table: 'codes', op: 'update', key: vToken, used_by: vPhone, used_by_plate: vPlate });

        return jsonResponse({
          ok: true,
          error_code: null,
          stamps: nextStamps,
          plate: vPlate,
        });
      });
    }

    if (url.pathname === '/rest/v1/rpc/sumar_sello_atomico' && method === 'POST') {
      const vPhone = String(body.p_phone || '').replace(/\D/g, '');
      const vPlate = String(body.p_plate || '').trim().toUpperCase();
      const maxStamps = Number(body.p_max_stamps ?? 5);
      const cKey = customerKey(vPhone, vPlate);
      const existing = customers.get(cKey);

      if (!existing) {
        return jsonResponse({
          ok: false,
          error_code: 'NOT_FOUND',
          error: 'Vehículo no encontrado para este cliente',
        });
      }

      const nextStamps = Math.min(existing.stamps + 1, maxStamps);
      if (nextStamps !== existing.stamps) {
        mutations.push({ table: 'customers', op: 'sumar_sello_atomico', key: cKey, stamps: nextStamps });
      }
      customers.set(cKey, { ...existing, stamps: nextStamps });
      return jsonResponse({ ok: true, stamps: nextStamps, plate: vPlate });
    }

    if (url.pathname === '/rest/v1/rpc/deshacer_sello_atomico' && method === 'POST') {
      const vPhone = String(body.p_phone || '').replace(/\D/g, '');
      const vPlate = String(body.p_plate || '').trim().toUpperCase();
      const cKey = customerKey(vPhone, vPlate);
      const existing = customers.get(cKey);

      if (!existing) {
        return jsonResponse({
          ok: false,
          error_code: 'NOT_FOUND',
          error: 'Vehículo no encontrado para este cliente',
        });
      }

      const nextStamps = Math.max(existing.stamps - 1, 0);
      if (nextStamps !== existing.stamps) {
        mutations.push({ table: 'customers', op: 'deshacer_sello_atomico', key: cKey, stamps: nextStamps });
      }
      customers.set(cKey, { ...existing, stamps: nextStamps });
      return jsonResponse({ ok: true, stamps: nextStamps, plate: vPlate });
    }

    // 2. Tabla `customers`
    if (url.pathname === '/rest/v1/customers') {
      const filters = parseEqFilters(url.searchParams);

      if (method === 'POST') {
        const rows = Array.isArray(body) ? body : [body];
        const ignoreDuplicates = prefer.includes('resolution=ignore-duplicates');
        const insertedOrUpdated = [];

        for (const row of rows) {
          const cKey = customerKey(row.phone, row.plate);
          const existing = customers.get(cKey);
          if (existing) {
            if (!ignoreDuplicates) {
              const overwritten = { ...existing, ...row };
              customers.set(cKey, overwritten);
              mutations.push({ table: 'customers', op: 'overwrite-upsert', key: cKey });
              insertedOrUpdated.push(overwritten);
            }
          } else {
            const created = {
              phone: row.phone,
              plate: row.plate,
              stamps: row.stamps ?? 0,
              created_at: new Date().toISOString(),
            };
            customers.set(cKey, created);
            mutations.push({ table: 'customers', op: 'insert', key: cKey });
            insertedOrUpdated.push(created);
          }
        }
        return jsonResponse(insertedOrUpdated, 201);
      }

      if (method === 'PATCH') {
        const matched = [];
        for (const [k, row] of customers.entries()) {
          const phoneOk = !filters.phone || row.phone === filters.phone;
          const plateOk = !filters.plate || row.plate === filters.plate;
          if (phoneOk && plateOk) {
            const updated = { ...row, ...body };
            customers.set(k, updated);
            mutations.push({ table: 'customers', op: 'update', key: k, body });
            matched.push(updated);
          }
        }
        if (accept.includes('application/vnd.pgrst.object+json')) {
          if (matched.length === 0) {
            return jsonResponse({ code: 'PGRST116', message: '0 rows' }, 406);
          }
          return jsonResponse(matched[0], 200);
        }
        return jsonResponse(matched, 200);
      }
    }

    // 3. Tabla `codes`
    if (url.pathname === '/rest/v1/codes') {
      const filters = parseEqFilters(url.searchParams);

      if (method === 'POST') {
        const rows = Array.isArray(body) ? body : [body];
        for (const row of rows) {
          codes.set(row.token, {
            token: row.token,
            used: Boolean(row.used),
            used_by: row.used_by ?? null,
            used_by_plate: row.used_by_plate ?? null,
            created_at: new Date().toISOString(),
          });
          mutations.push({ table: 'codes', op: 'insert', key: row.token });
        }
        return jsonResponse(rows, 201);
      }

      if (method === 'PATCH') {
        const matched = [];
        for (const [k, row] of codes.entries()) {
          const tokenOk = !filters.token || row.token === filters.token;
          const usedOk =
            filters.used === undefined || String(row.used) === String(filters.used);
          if (tokenOk && usedOk) {
            const updated = { ...row, ...body };
            codes.set(k, updated);
            mutations.push({ table: 'codes', op: 'update', key: k, body });
            matched.push(updated);
          }
        }
        return jsonResponse(matched, 200);
      }
    }

    throw new Error(`Endpoint inesperado en harness de pruebas: ${method} ${url.pathname}`);
  }

  return { customers, codes, mutations, snapshot, fakeFetch };
}

function makeOperatorCookie(overrides = {}) {
  const token = signSession({
    id: 'op-uuid-1',
    phone: '5512345678',
    name: 'Operador Test',
    ...overrides,
  });
  return `${SESSION_COOKIE_NAME}=${token}`;
}

describe('Pruebas de inmutabilidad y comportamiento real (Anti-Falsos Positivos)', () => {
  let harness;
  let originalFetch;
  let prevUrl;
  let prevKey;
  let prevSecret;

  beforeEach(() => {
    harness = createSupabaseMemoryHarness();
    originalFetch = globalThis.fetch;
    globalThis.fetch = harness.fakeFetch;

    prevUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    prevKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    prevSecret = process.env.OPERATOR_SESSION_SECRET;

    process.env.NEXT_PUBLIC_SUPABASE_URL = TEST_SUPABASE_URL;
    process.env.SUPABASE_SERVICE_ROLE_KEY = TEST_SERVICE_KEY;
    process.env.OPERATOR_SESSION_SECRET = TEST_SECRET;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;

    if (prevUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = prevUrl;

    if (prevKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = prevKey;

    if (prevSecret === undefined) delete process.env.OPERATOR_SESSION_SECRET;
    else process.env.OPERATOR_SESSION_SECRET = prevSecret;
  });

  it('1. Previene doble canje concurrente (Promise.all) y congela used_by / used_by_plate al primer ganador', async () => {
    const token = 'QR99-ABCD';
    harness.codes.set(token, {
      token,
      used: false,
      used_by: null,
      used_by_plate: null,
      created_at: new Date().toISOString(),
    });

    const reqA = new Request('http://localhost/api/validar-codigo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, phone: '5511112222', plate: 'JETTA' }),
    });

    const reqB = new Request('http://localhost/api/validar-codigo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, phone: '5533334444', plate: 'SENTRA' }),
    });

    const [resA, resB] = await Promise.all([validarCodigoPOST(reqA), validarCodigoPOST(reqB)]);
    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [200, 409]);

    const winnerIsA = resA.status === 200;
    const winnerPhone = winnerIsA ? '5511112222' : '5533334444';
    const winnerPlate = winnerIsA ? 'JETTA' : 'SENTRA';
    const loserPhone = winnerIsA ? '5533334444' : '5511112222';
    const loserPlate = winnerIsA ? 'SENTRA' : 'JETTA';

    const storedCode = harness.codes.get(token);
    assert.equal(storedCode.used, true);
    assert.equal(storedCode.used_by, winnerPhone);
    assert.equal(storedCode.used_by_plate, winnerPlate);

    assert.equal(harness.customers.get(`${winnerPhone}::${winnerPlate}`)?.stamps, 1);
    assert.equal(harness.customers.has(`${loserPhone}::${loserPlate}`), false);

    // Un tercer intento secuencial debe devolver 409 sin ninguna mutación
    const snapshotAfterWinner = harness.snapshot();
    const mutationsCount = harness.mutations.length;

    const resReplay = await validarCodigoPOST(
      new Request('http://localhost/api/validar-codigo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, phone: loserPhone, plate: loserPlate }),
      })
    );
    assert.equal(resReplay.status, 409);
    assert.equal(harness.snapshot(), snapshotAfterWinner);
    assert.equal(harness.mutations.length, mutationsCount);
  });

  it('2. Mantiene intactos los sellos (stamps = 3) al registrar una placa ya existente en POST /api/agregar-carro', async () => {
    harness.customers.set('5512345678::CIVIC', {
      phone: '5512345678',
      plate: 'CIVIC',
      stamps: 3,
      created_at: new Date().toISOString(),
    });

    const before = harness.snapshot();

    const res = await agregarCarroPOST(
      new Request('http://localhost/api/agregar-carro', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: '55 1234 5678', plate: 'civic' }),
      })
    );

    assert.equal(res.status, 200);
    assert.equal(harness.customers.get('5512345678::CIVIC').stamps, 3);
    assert.equal(harness.snapshot(), before);
    assert.equal(harness.mutations.length, 0);
  });

  it('3. Respeta límites estrictos 0 <= stamps <= 5 y rechaza vehículos inexistentes con 404 sin mutar estado', async () => {
    const cookie = makeOperatorCookie();

    // Caso tope superior: stamps === 5
    harness.customers.set('5512345678::TOPE', {
      phone: '5512345678',
      plate: 'TOPE',
      stamps: 5,
      created_at: new Date().toISOString(),
    });

    const resSumarMax = await sumarSelloPOST(
      new Request('http://localhost/api/sumar-sello', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', cookie },
        body: JSON.stringify({ phone: '5512345678', plate: 'TOPE' }),
      })
    );
    assert.equal(resSumarMax.status, 200);
    const dataMax = await resSumarMax.json();
    assert.equal(dataMax.stamps, 5);
    assert.equal(harness.customers.get('5512345678::TOPE').stamps, 5);

    const tokenAtMax = 'MAX5-0001';
    harness.codes.set(tokenAtMax, {
      token: tokenAtMax,
      used: false,
      used_by: null,
      used_by_plate: null,
      created_at: new Date().toISOString(),
    });

    const resValidarMax = await validarCodigoPOST(
      new Request('http://localhost/api/validar-codigo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: tokenAtMax, phone: '5512345678', plate: 'TOPE' }),
      })
    );
    assert.equal(resValidarMax.status, 200);
    assert.equal(harness.customers.get('5512345678::TOPE').stamps, 5);

    // Caso tope inferior: stamps === 0
    harness.customers.set('5512345678::CERO', {
      phone: '5512345678',
      plate: 'CERO',
      stamps: 0,
      created_at: new Date().toISOString(),
    });

    const resDeshacerMin = await deshacerSelloPOST(
      new Request('http://localhost/api/deshacer-sello', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', cookie },
        body: JSON.stringify({ phone: '5512345678', plate: 'CERO' }),
      })
    );
    assert.equal(resDeshacerMin.status, 200);
    const dataMin = await resDeshacerMin.json();
    assert.equal(dataMin.stamps, 0);
    assert.equal(harness.customers.get('5512345678::CERO').stamps, 0);

    // Vehículo inexistente -> 404 y cero mutaciones
    const snapBefore404 = harness.snapshot();
    const mutBefore404 = harness.mutations.length;

    for (const [handler, path] of [
      [sumarSelloPOST, '/api/sumar-sello'],
      [deshacerSelloPOST, '/api/deshacer-sello'],
      [canjearPremioPOST, '/api/canjear-premio'],
    ]) {
      const res404 = await handler(
        new Request(`http://localhost${path}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', cookie },
          body: JSON.stringify({ phone: '5599998888', plate: 'NOEXISTE' }),
        })
      );
      assert.equal(res404.status, 404);
      assert.equal(harness.customers.has('5599998888::NOEXISTE'), false);
    }

    assert.equal(harness.snapshot(), snapBefore404);
    assert.equal(harness.mutations.length, mutBefore404);
  });

  it('4. Resiste tampering de 1 carácter en payload/firma y rechaza contraseñas en texto plano o longitud igual', async () => {
    const validToken = signSession({
      id: 'op-1',
      phone: '5512345678',
      name: 'Operador',
    });
    const [payload, sig] = validToken.split('.');

    const flipChar = (str, idx) => {
      const ch = str[idx];
      const replacement = ch === 'A' ? 'B' : 'A';
      return str.slice(0, idx) + replacement + str.slice(idx + 1);
    };

    const tamperedPayloadToken = `${flipChar(payload, 2)}.${sig}`;
    const tamperedSigToken = `${payload}.${flipChar(sig, 2)}`;

    assert.equal(verifySession(tamperedPayloadToken), null);
    assert.equal(verifySession(tamperedSigToken), null);

    // Contraseña en texto plano almacenada sin hash y contraseña incorrecta de igual longitud
    const realHash = hashPassword('Clave12345');
    assert.equal(verifyPassword('Clave12345', 'Clave12345'), false);
    assert.equal(verifyPassword('Clave12346', realHash), false);
    assert.equal(verifyPassword('Clave12345', realHash), true);

    // Todos los endpoints administrativos deben responder 401 sin tocar DB
    harness.customers.set('5512345678::AUTO1', {
      phone: '5512345678',
      plate: 'AUTO1',
      stamps: 4,
      created_at: new Date().toISOString(),
    });
    harness.codes.set('LIVE-0001', {
      token: 'LIVE-0001',
      used: false,
      used_by: null,
      used_by_plate: null,
      created_at: new Date().toISOString(),
    });

    const snapBefore = harness.snapshot();

    const adminCases = [
      [generarCodigoPOST, {}],
      [anularCodigoPOST, { token: 'LIVE-0001' }],
      [sumarSelloPOST, { phone: '5512345678', plate: 'AUTO1' }],
      [deshacerSelloPOST, { phone: '5512345678', plate: 'AUTO1' }],
      [canjearPremioPOST, { phone: '5512345678', plate: 'AUTO1' }],
    ];

    for (const badToken of [tamperedPayloadToken, tamperedSigToken]) {
      for (const [handler, body] of adminCases) {
        const res = await handler(
          new Request('http://localhost/api/admin', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              cookie: `${SESSION_COOKIE_NAME}=${badToken}`,
            },
            body: JSON.stringify(body),
          })
        );
        assert.equal(res.status, 401);
        assert.equal(harness.mutations.length, 0);
        assert.equal(harness.snapshot(), snapBefore);
      }
    }
  });

  it('5. Garantiza efecto nulo en rechazos 404 y 410 al validar códigos inexistentes o vencidos', async () => {
    harness.codes.set('OLD0-0001', {
      token: 'OLD0-0001',
      used: false,
      used_by: null,
      used_by_plate: null,
      created_at: new Date(Date.now() - 120 * 1000).toISOString(), // > 90s
    });

    const snapBefore = harness.snapshot();

    // 404: código inexistente
    const res404 = await validarCodigoPOST(
      new Request('http://localhost/api/validar-codigo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: 'NOPE-9999', phone: '5512345678', plate: 'MAZDA' }),
      })
    );
    assert.equal(res404.status, 404);
    assert.equal(harness.mutations.length, 0);
    assert.equal(harness.snapshot(), snapBefore);

    // 410: código expirado (> 90s)
    const res410 = await validarCodigoPOST(
      new Request('http://localhost/api/validar-codigo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: 'OLD0-0001', phone: '5512345678', plate: 'MAZDA' }),
      })
    );
    assert.equal(res410.status, 410);
    assert.equal(harness.mutations.length, 0);
    assert.equal(harness.snapshot(), snapBefore);
  });
});
