import { NextResponse } from 'next/server';
import { supabaseServer } from '../../../lib/supabaseClient.js';

export const dynamic = 'force-dynamic';

const PLATE_REGEX = /^[A-Z0-9ÁÉÍÓÚÜÑ\s._-]{2,24}$/;

export async function POST(req) {
  try {
    const { phone, plate } = await req.json();
    if (!phone || !plate) {
      return NextResponse.json({ error: 'Faltan datos' }, { status: 400 });
    }

    const cleanPhone = String(phone).replace(/\D/g, '');
    const cleanPlate = String(plate).trim().replace(/\s+/g, ' ').toUpperCase();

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
    const { error } = await supabase
      .from('customers')
      .upsert(
        { phone: cleanPhone, plate: cleanPlate, stamps: 0 },
        { onConflict: 'phone,plate', ignoreDuplicates: true }
      );

    if (error) {
      console.error('Error en agregar-carro:', error);
      return NextResponse.json(
        { error: error.message || 'Error al agregar vehículo' },
        { status: 500 }
      );
    }

    const response = NextResponse.json({ ok: true, plate: cleanPlate });
    response.cookies.set('carwash_phone', cleanPhone, {
      path: '/',
      maxAge: 31536000,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production' || req.url.startsWith('https:'),
      httpOnly: false,
    });

    return response;
  } catch (err) {
    console.error('Error en agregar-carro:', err);
    return NextResponse.json(
      { error: err.message || 'Error al agregar vehículo' },
      { status: 500 }
    );
  }
}
