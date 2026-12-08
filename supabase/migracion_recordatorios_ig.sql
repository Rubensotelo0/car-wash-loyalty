-- =================================================================
-- MIGRACIÓN DE RECORDATORIOS SMS (INFOBIP) Y BONO INSTAGRAM (Idempotente)
-- Ejecutar en Supabase -> SQL Editor -> New query
-- =================================================================

-- 1. Columnas adicionales en `customers` para seguimiento de visitas, recordatorios y bono IG
ALTER TABLE public.customers ADD COLUMN IF NOT EXISTS last_visit_at timestamptz DEFAULT now();
ALTER TABLE public.customers ADD COLUMN IF NOT EXISTS last_reminder_at timestamptz;
ALTER TABLE public.customers ADD COLUMN IF NOT EXISTS ig_bonus_claimed boolean NOT NULL DEFAULT false;
ALTER TABLE public.customers ADD COLUMN IF NOT EXISTS opt_out boolean NOT NULL DEFAULT false;

-- 2. Historial de recordatorios enviados
CREATE TABLE IF NOT EXISTS public.reminder_logs (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  phone text NOT NULL,
  plate text,
  segment text NOT NULL,
  message_text text NOT NULL,
  status text NOT NULL DEFAULT 'PENDING',
  provider_message_id text,
  sent_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS reminder_logs_sent_at_idx ON public.reminder_logs (sent_at DESC);
CREATE INDEX IF NOT EXISTS reminder_logs_phone_idx ON public.reminder_logs (phone);

ALTER TABLE public.reminder_logs ENABLE ROW LEVEL SECURITY;

-- 3. RPC atómica para otorgar bono +1 sello por seguir Instagram (1 sola vez por teléfono)
CREATE OR REPLACE FUNCTION public.otorgar_bono_instagram(
  p_phone text,
  p_plate text,
  p_max_stamps int DEFAULT 5
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_phone text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_plate text := upper(trim(regexp_replace(coalesce(p_plate, ''), '\s+', ' ', 'g')));
  v_already_claimed boolean;
  v_target public.customers%ROWTYPE;
  v_new_stamps int;
BEGIN
  IF length(v_phone) <> 10 OR v_plate = '' THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error', 'Teléfono (10 dígitos) o vehículo inválido'
    );
  END IF;

  -- Bloquear todas las filas del teléfono para evitar doble reclamo simultáneo entre autos
  PERFORM 1
  FROM public.customers
  WHERE phone = v_phone
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error', 'Cliente no encontrado'
    );
  END IF;

  SELECT EXISTS(
    SELECT 1
    FROM public.customers
    WHERE phone = v_phone AND ig_bonus_claimed = true
  ) INTO v_already_claimed;

  IF v_already_claimed THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error', 'Este número ya reclamó el bono único de Instagram'
    );
  END IF;

  SELECT * INTO v_target
  FROM public.customers
  WHERE phone = v_phone AND plate = v_plate;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error', 'Vehículo no encontrado para este cliente'
    );
  END IF;

  IF v_target.stamps >= p_max_stamps THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error', 'Este vehículo ya tiene los 5 sellos completos'
    );
  END IF;

  v_new_stamps := LEAST(v_target.stamps + 1, p_max_stamps);

  UPDATE public.customers
  SET stamps = v_new_stamps,
      ig_bonus_claimed = true,
      last_visit_at = now()
  WHERE phone = v_phone AND plate = v_plate;

  RETURN jsonb_build_object(
    'ok', true,
    'stamps', v_new_stamps,
    'plate', v_plate,
    'ig_bonus_claimed', true
  );
END;
$$;

REVOKE ALL ON FUNCTION public.otorgar_bono_instagram(text, text, int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.otorgar_bono_instagram(text, text, int) TO service_role;
