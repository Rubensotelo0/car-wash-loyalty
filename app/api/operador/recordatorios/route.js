import { NextResponse } from 'next/server';
import { supabaseServer } from '../../../../lib/supabaseClient.js';
import { requireOperator } from '../../../../lib/operatorAuth.js';
import {
  buildReminderCandidates,
  executeReminderCampaign,
  normalizeMxPhone,
  sendInfobipSmsBatch,
  summarizeCandidatesBySegment,
} from '../../../../lib/infobip.js';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
  Pragma: 'no-cache',
  Expires: '0',
};

export async function GET(req) {
  const operator = requireOperator(req);
  if (!operator) {
    return NextResponse.json(
      { ok: false, error: 'No autorizado' },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const supabase = supabaseServer();
    const [{ data: customers, error: custErr }, { data: recentLogs, error: logsErr }] =
      await Promise.all([
        supabase.from('customers').select('*'),
        supabase
          .from('reminder_logs')
          .select('*')
          .order('sent_at', { ascending: false })
          .limit(15),
      ]);

    if (custErr) {
      console.error('Error consultando customers:', custErr);
      return NextResponse.json(
        { ok: false, error: 'Error al consultar clientes' },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    if (logsErr) {
      console.error('Error consultando reminder_logs:', logsErr);
    }

    const candidates = buildReminderCandidates(customers || []);
    const bySegment = summarizeCandidatesBySegment(candidates);

    return NextResponse.json(
      {
        ok: true,
        totalEligible: candidates.length,
        bySegment,
        preview: candidates.slice(0, 20),
        recentLogs: recentLogs || [],
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error('Error en GET /api/operador/recordatorios:', err);
    return NextResponse.json(
      { ok: false, error: err.message || 'Error al calcular recordatorios' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function POST(req) {
  const operator = requireOperator(req);
  if (!operator) {
    return NextResponse.json({ ok: false, error: 'No autorizado' }, { status: 401 });
  }

  try {
    const body = await req.json().catch(() => ({}));
    const { mode, testPhone, limit } = body || {};
    const supabase = supabaseServer();

    if (mode === 'test') {
      const targetRaw = testPhone || operator.phone;
      const cleanTestPhone = String(targetRaw ?? '').replace(/\D/g, '');
      if (cleanTestPhone.length !== 10) {
        return NextResponse.json(
          { ok: false, error: 'El número de prueba debe tener exactamente 10 dígitos' },
          { status: 400 }
        );
      }

      const to = normalizeMxPhone(cleanTestPhone);
      const text =
        'La Carpita: SMS de prueba del panel de operador. Siguenos: https://www.instagram.com/car_wash_la_carpita';

      const smsRes = await sendInfobipSmsBatch([{ to, text }]);
      const providerMsg = smsRes.results[0] || null;
      const nowIso = new Date().toISOString();

      await supabase.from('reminder_logs').insert({
        phone: cleanTestPhone,
        plate: 'TEST',
        segment: 'TEST',
        message_text: text,
        status: providerMsg?.status?.groupName || (smsRes.ok ? 'PENDING' : 'FAILED'),
        provider_message_id: providerMsg?.messageId || null,
        sent_at: nowIso,
      });

      if (!smsRes.ok) {
        return NextResponse.json(
          {
            ok: false,
            error: smsRes.raw?.requestError?.serviceException?.text || 'Error al enviar SMS de prueba',
            results: smsRes.results,
          },
          { status: 502 }
        );
      }

      return NextResponse.json({
        ok: true,
        mode: 'test',
        sentCount: 1,
        to,
        results: smsRes.results,
      });
    }

    if (mode === 'campaign') {
      const safeLimit = Math.min(Math.max(1, Number(limit) || 50), 100);
      const campaign = await executeReminderCampaign(supabase, safeLimit);

      if (!campaign.ok) {
        return NextResponse.json(
          {
            ok: false,
            error: 'Infobip rechazó el envío de la campaña',
            ...campaign,
          },
          { status: 502 }
        );
      }

      return NextResponse.json({
        mode: 'campaign',
        ...campaign,
      });
    }

    return NextResponse.json(
      { ok: false, error: 'Modo inválido. Usa "test" o "campaign".' },
      { status: 400 }
    );
  } catch (err) {
    console.error('Error en POST /api/operador/recordatorios:', err);
    return NextResponse.json(
      { ok: false, error: err.message || 'Error al enviar recordatorios' },
      { status: 500 }
    );
  }
}
