CREATE TABLE IF NOT EXISTS public.instagram_claims (
  ig_username TEXT PRIMARY KEY,
  phone TEXT NOT NULL UNIQUE,
  plate TEXT,
  claimed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.instagram_claims ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS ig_username TEXT;

DROP FUNCTION IF EXISTS public.otorgar_bono_instagram(text, text, integer);

CREATE OR REPLACE FUNCTION public.otorgar_bono_instagram(
  p_phone TEXT,
  p_plate TEXT,
  p_ig_username TEXT,
  p_max_stamps INT DEFAULT 5
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_phone TEXT := regexp_replace(COALESCE(p_phone, ''), '\D', '', 'g');
  v_plate TEXT := upper(trim(COALESCE(p_plate, '')));
  v_ig TEXT := lower(regexp_replace(trim(COALESCE(p_ig_username, '')), '^@+', ''));
  v_max INT := GREATEST(1, COALESCE(p_max_stamps, 5));
  v_customer RECORD;
  v_new_stamps INT;
BEGIN
  IF length(v_phone) <> 10 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'El numero celular debe tener 10 digitos.');
  END IF;

  IF v_ig !~ '^[a-z0-9._]{1,30}$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Ingresa un @usuario de Instagram valido.');
  END IF;

  PERFORM 1 FROM public.customers WHERE phone = v_phone FOR UPDATE;

  IF EXISTS (SELECT 1 FROM public.instagram_claims WHERE phone = v_phone)
     OR EXISTS (SELECT 1 FROM public.customers WHERE phone = v_phone AND ig_bonus_claimed = TRUE) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Este telefono ya reclamo su bono de Instagram.');
  END IF;

  IF EXISTS (SELECT 1 FROM public.instagram_claims WHERE ig_username = v_ig) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'El usuario @' || v_ig || ' ya fue usado por otro cliente.');
  END IF;

  SELECT * INTO v_customer
  FROM public.customers
  WHERE phone = v_phone AND upper(plate) = v_plate
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'No se encontro el vehiculo ' || v_plate || '.');
  END IF;

  IF COALESCE(v_customer.stamps, 0) >= v_max THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Este auto ya tiene sus ' || v_max || ' sellos completos.');
  END IF;

  INSERT INTO public.instagram_claims (ig_username, phone, plate)
  VALUES (v_ig, v_phone, v_plate);

  v_new_stamps := LEAST(COALESCE(v_customer.stamps, 0) + 1, v_max);

  UPDATE public.customers
  SET stamps = v_new_stamps,
      ig_bonus_claimed = TRUE,
      ig_username = v_ig
  WHERE id = v_customer.id;

  UPDATE public.customers
  SET ig_bonus_claimed = TRUE,
      ig_username = v_ig
  WHERE phone = v_phone AND id <> v_customer.id;

  RETURN jsonb_build_object(
    'ok', true,
    'phone', v_phone,
    'plate', v_plate,
    'ig_username', '@' || v_ig,
    'stamps', v_new_stamps
  );

EXCEPTION
  WHEN unique_violation THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Este telefono o cuenta @' || v_ig || ' ya reclamo el bono.');
END;
$$;
