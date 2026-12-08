import { NextResponse } from 'next/server';
import { supabaseServer } from '../../../../lib/supabaseClient.js';
import { executeReminderCampaign } from '../../../../lib/infobip.js';

export const dynamic = 'force-dynamic';

export async function GET(req) {
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = req.headers.get('authorization');

  if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ ok: false, error: 'No autorizado' }, { status: 401 });
  }

  try {
    const supabase = supabaseServer();
    const campaign = await executeReminderCampaign(supabase, 50);

    if (!campaign.ok) {
      return NextResponse.json(
        { ok: false, error: 'Error al enviar lote automático en Infobip', ...campaign },
        { status: 502 }
      );
    }

    return NextResponse.json({
      ok: true,
      totalEligible: campaign.totalEligible,
      sentCount: campaign.sentCount,
      bySegment: campaign.bySegment,
    });
  } catch (err) {
    console.error('Error en cron de recordatorios:', err);
    return NextResponse.json(
      { ok: false, error: err.message || 'Error interno en cron de recordatorios' },
      { status: 500 }
    );
  }
}
