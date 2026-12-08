import { NextResponse } from 'next/server';
import { supabaseServer } from '../../../../lib/supabaseClient.js';
import {
  SESSION_COOKIE_NAME,
  getSessionCookieOptions,
  signSession,
  verifyPassword,
} from '../../../../lib/operatorAuth.js';

export const dynamic = 'force-dynamic';

export async function POST(req) {
  try {
    const { phone, password } = await req.json();
    if (!phone || !password) {
      return NextResponse.json(
        { ok: false, error: 'Ingresa tu número celular y contraseña' },
        { status: 400 }
      );
    }

    const cleanPhone = String(phone).replace(/\D/g, '');
    const rawPass = String(password);

    if (cleanPhone.length < 10) {
      return NextResponse.json(
        { ok: false, error: 'El número celular debe tener 10 dígitos' },
        { status: 400 }
      );
    }

    if (!rawPass.trim()) {
      return NextResponse.json(
        { ok: false, error: 'Ingresa tu contraseña de operador' },
        { status: 400 }
      );
    }

    const supabase = supabaseServer();
    const { data: operator, error } = await supabase
      .from('operators')
      .select('id, phone, password, name, is_active')
      .eq('phone', cleanPhone)
      .eq('is_active', true)
      .single();

    if (error || !operator || !verifyPassword(rawPass, operator.password)) {
      return NextResponse.json(
        { ok: false, error: 'Credenciales inválidas o acceso no autorizado' },
        { status: 401 }
      );
    }

    const sessionToken = signSession({
      id: operator.id,
      phone: operator.phone,
      name: operator.name || 'Operador',
    });

    const response = NextResponse.json({
      ok: true,
      operator: {
        id: operator.id,
        name: operator.name || 'Operador',
        phone: operator.phone,
      },
    });

    response.cookies.set(SESSION_COOKIE_NAME, sessionToken, getSessionCookieOptions());

    return response;
  } catch (err) {
    console.error('Error en login operador:', err);
    return NextResponse.json(
      { ok: false, error: err.message || 'Error en el servidor al autenticar' },
      { status: 500 }
    );
  }
}
