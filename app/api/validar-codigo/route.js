import { NextResponse } from 'next/server';
import { supabaseServer, MAX_STAMPS, TTL_MS } from '../../../lib/supabaseClient.js';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
  Pragma: 'no-cache',
  Expires: '0',
};

const ERROR_STATUS_MAP = {
  INVALID_INPUT: 400,
  NOT_FOUND: 404,
  ALREADY_USED: 409,
  EXPIRED: 410,
};

const PLATE_REGEX = /^[A-Z0-9ÁÉÍÓÚÜÑ\s._-]{2,24}$/;

export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const rawToken = searchParams.get('token');
    if (!rawToken) {
      return NextResponse.json(
        { valid: false, error: 'Falta el código' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const cleanToken = String(rawToken).trim().toUpperCase();
    const supabase = supabaseServer();

    const { data: code, error: codeErr } = await supabase
      .from('codes')
      .select('*')
      .eq('token', cleanToken)
      .single();

    if (codeErr || !code) {
      return NextResponse.json(
        { valid: false, error: 'Código inválido o no encontrado' },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }
    if (code.used) {
      return NextResponse.json(
        { valid: false, error: 'Este código ya fue usado' },
        { status: 409, headers: NO_STORE_HEADERS }
      );
    }
    const age = Date.now() - new Date(code.created_at).getTime();
    if (age > TTL_MS) {
      return NextResponse.json(
        { valid: false, error: 'Código vencido (expiró tras 90s)' },
        { status: 410, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      { valid: true, token: cleanToken },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error('Error al consultar código:', err);
    return NextResponse.json(
      { valid: false, error: err.message || 'Error al verificar código' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function POST(req) {
  try {
    const { token, phone, plate } = await req.json();
    if (!token || !phone || !plate) {
      return NextResponse.json(
        { error: 'Faltan datos (código, teléfono o vehículo)' },
        { status: 400 }
      );
    }

    const cleanPhone = String(phone).replace(/\D/g, '');
    const cleanPlate = String(plate).trim().replace(/\s+/g, ' ').toUpperCase();
    const cleanToken = String(token).trim().toUpperCase();

    if (!cleanToken) {
      return NextResponse.json({ error: 'Falta el código' }, { status: 400 });
    }

    if (cleanPhone.length !== 10) {
      return NextResponse.json(
        { error: 'El número celular debe tener exactamente 10 dígitos' },
        { status: 400 }
      );
    }

    if (!PLATE_REGEX.test(cleanPlate)) {
      return NextResponse.json(
        { error: 'Nombre o placa de vehículo inválido (2 a 24 caracteres permitidos)' },
        { status: 400 }
      );
    }

    const supabase = supabaseServer();
    const { data, error } = await supabase.rpc('validar_y_consumir_codigo', {
      p_token: cleanToken,
      p_phone: cleanPhone,
      p_plate: cleanPlate,
      p_ttl_ms: TTL_MS,
      p_max_stamps: MAX_STAMPS,
    });

    if (error) {
      console.error('Error en RPC validar_y_consumir_codigo:', error);
      return NextResponse.json(
        { error: 'No se pudo validar el código en la base de datos' },
        { status: 500 }
      );
    }

    if (!data?.ok) {
      const status = ERROR_STATUS_MAP[data?.error_code] || 400;
      return NextResponse.json(
        { error: data?.error || 'No se pudo validar el código' },
        { status }
      );
    }

    const response = NextResponse.json(
      { ok: true, stamps: data.stamps, plate: data.plate },
      { headers: NO_STORE_HEADERS }
    );

    response.cookies.set('carwash_phone', cleanPhone, {
      path: '/',
      maxAge: 31536000,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production' || req.url.startsWith('https:'),
      httpOnly: false,
    });

    return response;
  } catch (err) {
    console.error('Error en validar-codigo:', err);
    return NextResponse.json(
      { error: err.message || 'Error al validar el código' },
      { status: 500 }
    );
  }
}
