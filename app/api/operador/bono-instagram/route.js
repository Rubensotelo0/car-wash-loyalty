import { NextResponse } from 'next/server';
import { supabaseServer, MAX_STAMPS } from '../../../../lib/supabaseClient.js';
import { requireOperator } from '../../../../lib/operatorAuth.js';

export const dynamic = 'force-dynamic';

const PLATE_REGEX = /^[A-Z0-9ÁÉÍÓÚÜÑ\s._-]{2,24}$/;
const IG_USER_REGEX = /^[a-z0-9._]{1,30}$/;

export async function POST(req) {
  const operator = requireOperator(req);
  if (!operator) {
    return NextResponse.json({ ok: false, error: 'No autorizado' }, { status: 401 });
  }

  try {
    const { phone, plate, igUsername } = await req.json();
    if (!phone || !plate) {
      return NextResponse.json({ ok: false, error: 'Faltan datos' }, { status: 400 });
    }

    const cleanPhone = String(phone).replace(/\D/g, '');
    const cleanPlate = String(plate).trim().replace(/\s+/g, ' ').toUpperCase();
    const cleanIg = String(igUsername || '').trim().replace(/^@+/, '').toLowerCase();

    if (cleanPhone.length !== 10) {
      return NextResponse.json(
        { ok: false, error: 'El número celular debe tener exactamente 10 dígitos' },
        { status: 400 }
      );
    }

    if (!PLATE_REGEX.test(cleanPlate)) {
      return NextResponse.json(
        { ok: false, error: 'Nombre o placa de vehículo inválido (2 a 24 caracteres)' },
        { status: 400 }
      );
    }

    if (!IG_USER_REGEX.test(cleanIg)) {
      return NextResponse.json(
        { ok: false, error: 'Escribe el @usuario de Instagram válido del cliente' },
        { status: 400 }
      );
    }

    const supabase = supabaseServer();
    const { data, error } = await supabase.rpc('otorgar_bono_instagram', {
      p_phone: cleanPhone,
      p_plate: cleanPlate,
      p_ig_username: cleanIg,
      p_max_stamps: MAX_STAMPS,
    });

    if (error) {
      console.error('Error en RPC otorgar_bono_instagram:', error);
      return NextResponse.json(
        { ok: false, error: 'Error al otorgar el bono de Instagram' },
        { status: 500 }
      );
    }

    if (!data?.ok) {
      return NextResponse.json(
        { ok: false, error: data?.error || 'No se pudo otorgar el bono de Instagram' },
        { status: 409 }
      );
    }

    return NextResponse.json({
      ok: true,
      stamps: data.stamps,
      plate: data.plate,
      ig_username: data.ig_username,
      ig_bonus_claimed: true,
    });
  } catch (err) {
    console.error('Error en bono-instagram:', err);
    return NextResponse.json(
      { ok: false, error: err.message || 'Error interno al procesar bono Instagram' },
      { status: 500 }
    );
  }
}
