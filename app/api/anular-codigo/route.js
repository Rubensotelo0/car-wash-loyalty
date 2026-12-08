import { NextResponse } from 'next/server';
import { supabaseServer } from '../../../lib/supabaseClient.js';
import { requireOperator } from '../../../lib/operatorAuth.js';

export const dynamic = 'force-dynamic';

// El operador anula un código antes de que se use (por error, cliente equivocado, etc.)
export async function POST(req) {
  const operator = requireOperator(req);
  if (!operator) {
    return NextResponse.json({ ok: false, error: 'No autorizado' }, { status: 401 });
  }

  try {
    const { token } = await req.json();
    if (!token || !String(token).trim()) {
      return NextResponse.json({ ok: false, error: 'Falta el código a anular' }, { status: 400 });
    }

    const cleanToken = String(token).trim().toUpperCase();
    const supabase = supabaseServer();
    const { error } = await supabase
      .from('codes')
      .update({ used: true })
      .eq('token', cleanToken)
      .eq('used', false);

    if (error) {
      console.error('Error al anular código:', error);
      return NextResponse.json({ ok: false, error: 'No se pudo anular el código' }, { status: 500 });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('Error en anular-codigo:', err);
    return NextResponse.json(
      { ok: false, error: err.message || 'Error al anular el código' },
      { status: 500 }
    );
  }
}
