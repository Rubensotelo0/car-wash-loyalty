import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { supabaseServer } from '../../../lib/supabaseClient.js';
import { requireOperator } from '../../../lib/operatorAuth.js';

export const dynamic = 'force-dynamic';

const TOKEN_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function randToken() {
  const part = (len) => {
    let out = '';
    for (let i = 0; i < len; i++) {
      out += TOKEN_ALPHABET[crypto.randomInt(0, TOKEN_ALPHABET.length)];
    }
    return out;
  };
  return `${part(4)}-${part(4)}`;
}

// El operador genera un código de un solo uso al terminar un lavado.
export async function POST(req) {
  const operator = requireOperator(req);
  if (!operator) {
    return NextResponse.json({ ok: false, error: 'No autorizado' }, { status: 401 });
  }

  try {
    const supabase = supabaseServer();
    const token = randToken();
    const { error } = await supabase.from('codes').insert({ token, used: false });
    if (error) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    }
    return NextResponse.json({ token, created_at: new Date().toISOString() });
  } catch (err) {
    console.error('Error en generar-codigo:', err);
    return NextResponse.json(
      { ok: false, error: err.message || 'Error al generar código' },
      { status: 500 }
    );
  }
}
