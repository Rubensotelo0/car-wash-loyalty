import { NextResponse } from 'next/server';
import { supabaseServer } from '../../../../lib/supabaseClient.js';
import {
  SESSION_COOKIE_NAME,
  getSessionCookieOptions,
  requireOperator,
  signSession,
} from '../../../../lib/operatorAuth.js';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
  Pragma: 'no-cache',
  Expires: '0',
};

export async function GET(req) {
  try {
    const session = requireOperator(req);
    if (!session) {
      return NextResponse.json({ authenticated: false }, { headers: NO_STORE_HEADERS });
    }

    const supabase = supabaseServer();
    const { data: operator, error } = await supabase
      .from('operators')
      .select('id, phone, name, is_active')
      .eq('id', session.id)
      .eq('phone', session.phone)
      .eq('is_active', true)
      .single();

    if (error || !operator) {
      return NextResponse.json({ authenticated: false }, { headers: NO_STORE_HEADERS });
    }

    const renewedToken = signSession({
      id: operator.id,
      phone: operator.phone,
      name: operator.name || 'Operador',
    });

    const response = NextResponse.json(
      {
        authenticated: true,
        operator: {
          id: operator.id,
          name: operator.name || 'Operador',
          phone: operator.phone,
        },
      },
      { headers: NO_STORE_HEADERS }
    );

    response.cookies.set(SESSION_COOKIE_NAME, renewedToken, getSessionCookieOptions());

    return response;
  } catch (err) {
    console.error('Error al verificar sesión de operador:', err);
    return NextResponse.json({ authenticated: false }, { headers: NO_STORE_HEADERS });
  }
}
