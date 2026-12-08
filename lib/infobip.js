const DEFAULT_INFOBIP_BASE_URL = 'https://vyz251.api.infobip.com';
const IG_URL = 'https://www.instagram.com/car_wash_la_carpita';
const SMS_MAX_CHARS = 155;
const COOLDOWN_DAYS = 10;
const MS_PER_HOUR = 1000 * 60 * 60;
const MS_PER_DAY = MS_PER_HOUR * 24;

export const REMINDER_SEGMENTS = [
  'PREMIO_LISTO',
  'A_UN_SELLO',
  'INACTIVO_IG',
  'BIENVENIDA_IG',
];

export function normalizeMxPhone(phone) {
  const digits = String(phone ?? '').replace(/\D/g, '');
  if (digits.length < 10) return null;
  return `52${digits.slice(-10)}`;
}

function sanitizeGsm7Plate(plate) {
  const ascii = String(plate ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9 ._-]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
  return ascii || 'AUTO';
}

function fitSmsTemplate(prefix, rawPlate, suffix) {
  const cleanPlate = sanitizeGsm7Plate(rawPlate);
  const available = Math.max(1, SMS_MAX_CHARS - prefix.length - suffix.length);
  const fittedPlate = cleanPlate.slice(0, available).trim() || 'AUTO';
  return `${prefix}${fittedPlate}${suffix}`.slice(0, SMS_MAX_CHARS);
}

function getVehiclePriorityRank(car) {
  const stamps = Number(car?.stamps ?? 0);
  if (stamps >= 5) return 0;
  if (stamps === 4) return 1;
  return 2;
}

function getVisitTimestampMs(car) {
  const raw = car?.last_visit_at || car?.created_at;
  if (!raw) return null;
  const ms = new Date(raw).getTime();
  return Number.isNaN(ms) ? null : ms;
}

function selectPriorityVehicle(groupRows) {
  return [...groupRows].sort((a, b) => {
    const rankDiff = getVehiclePriorityRank(a) - getVehiclePriorityRank(b);
    if (rankDiff !== 0) return rankDiff;

    const stampDiff = Number(b?.stamps ?? 0) - Number(a?.stamps ?? 0);
    if (stampDiff !== 0) return stampDiff;

    const aVisit = getVisitTimestampMs(a) ?? Number.MAX_SAFE_INTEGER;
    const bVisit = getVisitTimestampMs(b) ?? Number.MAX_SAFE_INTEGER;
    return aVisit - bVisit;
  })[0];
}

function buildSegmentMessage(car, igBonusClaimed, nowMs) {
  const visitMs = getVisitTimestampMs(car);
  if (visitMs === null) return null;

  const hoursSinceVisit = (nowMs - visitMs) / MS_PER_HOUR;
  const daysSinceVisit = hoursSinceVisit / 24;
  const stamps = Number(car?.stamps ?? 0);

  if (stamps >= 5 && daysSinceVisit >= 5) {
    return {
      segment: 'PREMIO_LISTO',
      text: fitSmsTemplate(
        'La Carpita: Tu ',
        car.plate,
        ` ya tiene su 6to lavado GRATIS listo! Te esperamos hoy para canjearlo. IG: ${IG_URL}`
      ),
    };
  }

  if (stamps === 4 && daysSinceVisit >= 7) {
    return {
      segment: 'A_UN_SELLO',
      text: fitSmsTemplate(
        'La Carpita: A tu ',
        car.plate,
        ` le falta solo 1 sello para su lavado GRATIS! Pasa esta semana. Sigue nuestro IG: ${IG_URL}`
      ),
    };
  }

  if (stamps >= 1 && stamps <= 3 && daysSinceVisit >= 12) {
    if (!igBonusClaimed) {
      return {
        segment: 'INACTIVO_IG',
        text: fitSmsTemplate(
          `La Carpita: Llevas ${stamps}/5 sellos en `,
          car.plate,
          `. Sigue nuestro IG, avisa al lavador y gana +1 sello: ${IG_URL}`
        ),
      };
    }
    return {
      segment: 'INACTIVO_IG',
      text: fitSmsTemplate(
        'La Carpita: Tu ',
        car.plate,
        ` lleva ${stamps}/5 sellos. Te esperamos esta semana para seguir sumando hacia tu lavado gratis!`
      ),
    };
  }

  if (stamps === 1 && !igBonusClaimed && hoursSinceVisit >= 2 && hoursSinceVisit <= 48) {
    return {
      segment: 'BIENVENIDA_IG',
      text: `Gracias por lavar en La Carpita! Sigue nuestro IG, dile al lavador y gana +1 sello extra: ${IG_URL}`,
    };
  }

  return null;
}

export function buildReminderCandidates(rows, now = new Date()) {
  if (!Array.isArray(rows) || rows.length === 0) return [];

  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  const grouped = new Map();

  for (const row of rows) {
    const digits = String(row?.phone ?? '').replace(/\D/g, '');
    if (digits.length < 10) continue;
    const phone10 = digits.slice(-10);
    if (!grouped.has(phone10)) {
      grouped.set(phone10, []);
    }
    grouped.get(phone10).push(row);
  }

  const candidates = [];

  for (const [phone10, groupRows] of grouped.entries()) {
    if (groupRows.some((r) => r.opt_out === true)) {
      continue;
    }

    let latestReminderMs = null;
    for (const row of groupRows) {
      if (!row.last_reminder_at) continue;
      const ms = new Date(row.last_reminder_at).getTime();
      if (!Number.isNaN(ms) && (latestReminderMs === null || ms > latestReminderMs)) {
        latestReminderMs = ms;
      }
    }

    if (latestReminderMs !== null && (nowMs - latestReminderMs) < COOLDOWN_DAYS * MS_PER_DAY) {
      continue;
    }

    const to = normalizeMxPhone(phone10);
    if (!to) continue;

    const igBonusClaimed = groupRows.some((r) => Boolean(r.ig_bonus_claimed));
    const priorityCar = selectPriorityVehicle(groupRows);
    if (!priorityCar) continue;

    const match = buildSegmentMessage(priorityCar, igBonusClaimed, nowMs);
    if (!match) continue;

    candidates.push({
      phone: phone10,
      to,
      plate: priorityCar.plate,
      stamps: Number(priorityCar.stamps ?? 0),
      igBonusClaimed,
      segment: match.segment,
      text: match.text,
    });
  }

  return candidates;
}

export function summarizeCandidatesBySegment(candidates) {
  const bySegment = {
    PREMIO_LISTO: 0,
    A_UN_SELLO: 0,
    INACTIVO_IG: 0,
    BIENVENIDA_IG: 0,
  };
  for (const c of candidates) {
    if (Object.prototype.hasOwnProperty.call(bySegment, c.segment)) {
      bySegment[c.segment] += 1;
    }
  }
  return bySegment;
}

export async function sendInfobipSmsBatch(messages) {
  if (!Array.isArray(messages) || messages.length === 0) {
    return { ok: true, results: [], raw: null };
  }

  const baseUrl = (process.env.INFOBIP_BASE_URL || DEFAULT_INFOBIP_BASE_URL).replace(/\/+$/, '');
  const apiKey = process.env.INFOBIP_API_KEY;
  const sender = process.env.INFOBIP_SENDER?.trim();

  if (!apiKey) {
    throw new Error('Falta configurar INFOBIP_API_KEY en las variables de entorno.');
  }

  const payload = {
    messages: messages.map((m) => ({
      ...(sender ? { from: sender } : {}),
      destinations: [{ to: m.to }],
      text: m.text,
    })),
  };

  const res = await fetch(`${baseUrl}/sms/2/text/advanced`, {
    method: 'POST',
    headers: {
      Authorization: `App ${apiKey}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(payload),
  });

  const raw = await res.json().catch(() => null);
  const results = Array.isArray(raw?.messages) ? raw.messages : [];

  return {
    ok: res.ok,
    status: res.status,
    results,
    raw,
  };
}

export async function executeReminderCampaign(supabase, limit = 50) {
  const safeLimit = Math.min(Math.max(1, Number(limit) || 50), 100);
  const { data: rows, error: custErr } = await supabase.from('customers').select('*');
  if (custErr) {
    throw new Error(custErr.message || 'Error al consultar clientes');
  }

  const allCandidates = buildReminderCandidates(rows || []);
  const bySegment = summarizeCandidatesBySegment(allCandidates);
  const batch = allCandidates.slice(0, safeLimit);

  if (batch.length === 0) {
    return {
      ok: true,
      totalEligible: 0,
      sentCount: 0,
      bySegment,
      results: [],
    };
  }

  const smsRes = await sendInfobipSmsBatch(
    batch.map((c) => ({ to: c.to, text: c.text }))
  );

  const nowIso = new Date().toISOString();
  const sentPhones = [...new Set(batch.map((c) => c.phone))];

  if (smsRes.ok) {
    const { error: updateErr } = await supabase
      .from('customers')
      .update({ last_reminder_at: nowIso })
      .in('phone', sentPhones);

    if (updateErr) {
      console.error('Error al actualizar last_reminder_at:', updateErr);
    }
  }

  const logRows = batch.map((c, idx) => {
    const providerMsg = smsRes.results[idx] || null;
    return {
      phone: c.phone,
      plate: c.plate,
      segment: c.segment,
      message_text: c.text,
      status: providerMsg?.status?.groupName || (smsRes.ok ? 'PENDING' : 'FAILED'),
      provider_message_id: providerMsg?.messageId || null,
      sent_at: nowIso,
    };
  });

  const { error: logErr } = await supabase.from('reminder_logs').insert(logRows);
  if (logErr) {
    console.error('Error al registrar reminder_logs:', logErr);
  }

  return {
    ok: smsRes.ok,
    status: smsRes.status,
    totalEligible: allCandidates.length,
    sentCount: smsRes.ok ? batch.length : 0,
    bySegment,
    results: smsRes.results,
    raw: smsRes.ok ? undefined : smsRes.raw,
  };
}
