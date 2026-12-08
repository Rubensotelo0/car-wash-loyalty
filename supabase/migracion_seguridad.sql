-- =================================================================
-- MIGRACIÓN DE SEGURIDAD, ATOMICIDAD Y RLS (Idempotente)
-- Ejecutar en Supabase -> SQL Editor -> New query
-- =================================================================

-- 1. RPC atómica para validar, crear/actualizar cliente y consumir código
--    Respeta el orden de FK: primero asegura fila en `customers`, luego marca `codes`.
CREATE OR REPLACE FUNCTION public.validar_y_consumir_codigo(
  p_token text,
  p_phone text,
  p_plate text,
  p_ttl_ms int DEFAULT 90000,
  p_max_stamps int DEFAULT 5
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_token text := upper(trim(coalesce(p_token, '')));
  v_phone text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_plate text := upper(trim(coalesce(p_plate, '')));
  v_code public.codes%ROWTYPE;
  v_age_ms double precision;
  v_stamps int;
BEGIN
  IF v_token = '' OR length(v_phone) < 10 OR v_plate = '' THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error_code', 'INVALID_INPUT',
      'error', 'Faltan datos válidos (código, teléfono de 10 dígitos o vehículo)'
    );
  END IF;

  -- Bloquear la fila del código hasta finalizar la transacción
  SELECT * INTO v_code
  FROM public.codes
  WHERE token = v_token
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error_code', 'NOT_FOUND',
      'error', 'Código inválido o no encontrado'
    );
  END IF;

  IF v_code.used THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error_code', 'ALREADY_USED',
      'error', 'Este código ya fue usado'
    );
  END IF;

  v_age_ms := EXTRACT(EPOCH FROM (now() - v_code.created_at)) * 1000.0;
  IF v_age_ms > p_ttl_ms THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error_code', 'EXPIRED',
      'error', 'Código vencido (expiró tras 90s)'
    );
  END IF;

  -- Primero garantizar existencia/incremento en `customers` (cumple FK codes -> customers)
  INSERT INTO public.customers (phone, plate, stamps)
  VALUES (v_phone, v_plate, LEAST(1, p_max_stamps))
  ON CONFLICT (phone, plate)
  DO UPDATE SET stamps = LEAST(public.customers.stamps + 1, p_max_stamps)
  RETURNING stamps INTO v_stamps;

  -- Ahora consumir el código registrando teléfono y placa
  UPDATE public.codes
  SET used = true,
      used_by = v_phone,
      used_by_plate = v_plate
  WHERE token = v_token
    AND used = false;

  RETURN jsonb_build_object(
    'ok', true,
    'error_code', null,
    'stamps', v_stamps,
    'plate', v_plate
  );
END;
$$;

-- 2. RPC atómica para sumar un sello manual sin crear registros inexistentes
CREATE OR REPLACE FUNCTION public.sumar_sello_atomico(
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
  v_plate text := upper(trim(coalesce(p_plate, '')));
  v_stamps int;
BEGIN
  UPDATE public.customers
  SET stamps = LEAST(stamps + 1, p_max_stamps)
  WHERE phone = v_phone
    AND plate = v_plate
  RETURNING stamps INTO v_stamps;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error_code', 'NOT_FOUND',
      'error', 'Vehículo no encontrado para este cliente'
    );
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'stamps', v_stamps,
    'plate', v_plate
  );
END;
$$;

-- 3. RPC atómica para deshacer un sello sin crear registros inexistentes
CREATE OR REPLACE FUNCTION public.deshacer_sello_atomico(
  p_phone text,
  p_plate text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_phone text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_plate text := upper(trim(coalesce(p_plate, '')));
  v_stamps int;
BEGIN
  UPDATE public.customers
  SET stamps = GREATEST(stamps - 1, 0)
  WHERE phone = v_phone
    AND plate = v_plate
  RETURNING stamps INTO v_stamps;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error_code', 'NOT_FOUND',
      'error', 'Vehículo no encontrado para este cliente'
    );
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'stamps', v_stamps,
    'plate', v_plate
  );
END;
$$;

-- Restringir ejecución de las RPCs únicamente a `service_role` (backend)
REVOKE ALL ON FUNCTION public.validar_y_consumir_codigo(text, text, text, int, int) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sumar_sello_atomico(text, text, int) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.deshacer_sello_atomico(text, text) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.validar_y_consumir_codigo(text, text, text, int, int) TO service_role;
GRANT EXECUTE ON FUNCTION public.sumar_sello_atomico(text, text, int) TO service_role;
GRANT EXECUTE ON FUNCTION public.deshacer_sello_atomico(text, text) TO service_role;

-- 4. Row Level Security (RLS) estricto: solo acceso vía `service_role` desde Next.js
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.operators ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Permitir lectura interna de operadores" ON public.operators;
