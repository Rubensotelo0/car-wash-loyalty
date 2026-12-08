import { NextResponse } from 'next/server';
import {
  SESSION_COOKIE_NAME,
  getSessionCookieOptions,
  requireOperator,
} from '../../../../lib/operatorAuth.js';

export const dynamic = 'force-dynamic';

export async function POST(req) {
  requireOperator(req);
  const response = NextResponse.json({ ok: true });
  response.cookies.set(SESSION_COOKIE_NAME, '', getSessionCookieOptions(0));
  return response;
}
