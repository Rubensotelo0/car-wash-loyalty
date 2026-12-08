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
    const { data, error } = await supabase
      .from('customers')
      .update({ stamps: 0 })
      .eq('phone', cleanPhone)
      .eq('plate', cleanPlate)
      .select('stamps')
      .maybeSingle();

    if (error) {
      console.error('Error en canjear-premio:', error);
      return NextResponse.json(
        { ok: false, error: 'Error al canjear premio' },
        { status: 500 }
      );
    }

    if (!data) {
      return NextResponse.json(
        { ok: false, error: 'Vehículo no encontrado para este cliente' },
        { status: 404 }
      );
    }

    return NextResponse.json({ ok: true, stamps: data.stamps });
  } catch (err) {
    console.error('Error en canjear-premio:', err);
    return NextResponse.json(
      { ok: false, error: err.message || 'Error al canjear premio' },
      { status: 500 }
    );
  }
}
