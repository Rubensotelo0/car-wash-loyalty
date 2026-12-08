import crypto from 'node:crypto';

export const SESSION_COOKIE_NAME = 'operator_session';
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 días

const SCRYPT_KEYLEN = 64;
const SCRYPT_SALT_BYTES = 16;
const MIN_SECRET_LENGTH = 16;

function getSessionSecret() {
  const secret = process.env.OPERATOR_SESSION_SECRET;
  if (!secret || typeof secret !== 'string' || secret.trim().length < MIN_SECRET_LENGTH) {
    throw new Error(
      `OPERATOR_SESSION_SECRET no configurado o demasiado corto (mínimo ${MIN_SECRET_LENGTH} caracteres).`
    );
  }
  return secret;
}

/**
 * Genera un hash seguro con `scrypt` y salt aleatorio en formato `scrypt$<salt>$<hash>`.
 */
export function hashPassword(plain) {
  if (typeof plain !== 'string' || plain.length === 0) {
    throw new Error('La contraseña debe ser una cadena no vacía.');
  }
  const salt = crypto.randomBytes(SCRYPT_SALT_BYTES).toString('hex');
  const derived = crypto.scryptSync(plain, salt, SCRYPT_KEYLEN).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

/**
 * Verifica una contraseña en texto plano contra un hash `scrypt$<salt>$<hash>`
 * usando comparación en tiempo constante.
 */
export function verifyPassword(plain, storedHash) {
  if (typeof plain !== 'string' || typeof storedHash !== 'string' || !plain || !storedHash) {
    return false;
  }

  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    return false;
  }

  const [, salt, hashHex] = parts;
  if (!salt || !hashHex) {
    return false;
  }

  try {
    const storedBuf = Buffer.from(hashHex, 'hex');
    if (storedBuf.length !== SCRYPT_KEYLEN) {
      return false;
    }
    const derivedBuf = crypto.scryptSync(plain, salt, SCRYPT_KEYLEN);
    if (derivedBuf.length !== storedBuf.length) {
      return false;
    }
    return crypto.timingSafeEqual(storedBuf, derivedBuf);
  } catch {
    return false;
  }
}

/**
 * Firma un payload de sesión con HMAC-SHA256 y expiración explícita (`exp` en segundos UNIX).
 */
export function signSession(payload) {
  if (!payload || typeof payload !== 'object') {
    throw new Error('El payload de sesión debe ser un objeto.');
  }
  const secret = getSessionSecret();
  const nowSec = Math.floor(Date.now() / 1000);
  const body = {
    ...payload,
    iat: typeof payload.iat === 'number' ? payload.iat : nowSec,
    exp: typeof payload.exp === 'number' ? payload.exp : nowSec + SESSION_TTL_SECONDS,
  };

  const encodedPayload = Buffer.from(JSON.stringify(body), 'utf8').toString('base64url');
  const signature = crypto.createHmac('sha256', secret).update(encodedPayload).digest('base64url');
  return `${encodedPayload}.${signature}`;
}

/**
 * Verifica firma HMAC-SHA256 y expiración de una cookie de sesión.
 * Falla de forma segura retornando `null` ante ausencia de secreto, manipulación o expiración.
 */
export function verifySession(cookieValue) {
  if (!cookieValue || typeof cookieValue !== 'string') {
    return null;
  }

  let secret;
  try {
    secret = getSessionSecret();
  } catch {
    return null;
  }

  const dotIdx = cookieValue.indexOf('.');
  if (dotIdx <= 0 || dotIdx === cookieValue.length - 1) {
    return null;
  }

  const encodedPayload = cookieValue.slice(0, dotIdx);
  const providedSig = cookieValue.slice(dotIdx + 1);
  if (providedSig.includes('.')) {
    return null;
  }

  try {
    const expectedSig = crypto
      .createHmac('sha256', secret)
      .update(encodedPayload)
      .digest('base64url');

    const providedBuf = Buffer.from(providedSig, 'utf8');
    const expectedBuf = Buffer.from(expectedSig, 'utf8');
    if (providedBuf.length !== expectedBuf.length) {
      return null;
    }
    if (!crypto.timingSafeEqual(providedBuf, expectedBuf)) {
      return null;
    }

    const decoded = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8'));
    if (!decoded || typeof decoded !== 'object' || typeof decoded.exp !== 'number') {
      return null;
    }

    const nowSec = Date.now() / 1000;
    if (nowSec >= decoded.exp) {
      return null;
    }

    return decoded;
  } catch {
    return null;
  }
}

function parseCookieFromHeader(cookieHeader, name) {
  if (!cookieHeader || typeof cookieHeader !== 'string') return null;
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const eqIdx = pair.indexOf('=');
    if (eqIdx === -1) continue;
    const key = pair.slice(0, eqIdx).trim();
    if (key === name) {
      const rawVal = pair.slice(eqIdx + 1).trim();
      try {
        return decodeURIComponent(rawVal);
      } catch {
        return rawVal;
      }
    }
  }
  return null;
}

/**
 * Extrae y valida la cookie `operator_session` desde un `Request` o `NextRequest`.
 * Retorna los datos del operador autenticado o `null`.
 */
export function requireOperator(request) {
  if (!request) return null;

  let token = null;
  if (typeof request.cookies?.get === 'function') {
    token = request.cookies.get(SESSION_COOKIE_NAME)?.value ?? null;
  }

  if (!token && typeof request.headers?.get === 'function') {
    token = parseCookieFromHeader(request.headers.get('cookie'), SESSION_COOKIE_NAME);
  }

  const session = verifySession(token);
  if (!session || !session.id || !session.phone) {
    return null;
  }

  return {
    id: session.id,
    phone: session.phone,
    name: session.name || 'Operador',
  };
}

/**
 * Opciones estrictas de cookie compartidas entre login y logout.
 */
export function getSessionCookieOptions(maxAge = SESSION_TTL_SECONDS) {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge,
  };
}
