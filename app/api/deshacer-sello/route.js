import { NextResponse } from 'next/server';
import { supabaseServer } from '../../../lib/supabaseClient.js';
import { requireOperator } from '../../../lib/operatorAuth.js';

export const dynamic = 'force-dynamic';

export async function POST(req) {
  const operator = requireOperator(req);
  if (!operator) {
    return NextResponse.json({ ok: false, error: 'No autorizado' }, { status: 401 });
  }

  try {
    const { phone, plate } = await req.json();
    if (!phone || !plate) {
      return NextResponse.json({ ok: false, error: 'Faltan datos' }, { status: 400 });
    }

    const cleanPhone = String(phone).replace(/\D/g, '');
    const cleanPlate = String(plate).trim().toUpperCase();
    if (cleanPhone.length < 10 || !cleanPlate) {
      return NextResponse.json(
        { ok: false, error: 'Teléfono o vehículo inválido' },
        { status: 400 }
      );
    }

    const supabase = supabaseServer();
    const { data, error } = await supabase.rpc('deshacer_sello_atomico', {
      p_phone: cleanPhone,
      p_plate: cleanPlate,
    });

    if (error) {
      console.error('Error en deshacer_sello_atomico:', error);
      return NextResponse.json(
        { ok: false, error: 'Error al deshacer sello' },
        { status: 500 }
      );
    }

    if (!data?.ok) {
      return NextResponse.json(
        { ok: false, error: data?.error || 'Vehículo no encontrado' },
        { status: 404 }
      );
    }

    return NextResponse.json({ ok: true, stamps: data.stamps, plate: data.plate });
  } catch (err) {
    console.error('Error en deshacer-sello:', err);
    return NextResponse.json(
      { ok: false, error: err.message || 'Error al deshacer sello' },
      { status: 500 }
    );
  }
}
