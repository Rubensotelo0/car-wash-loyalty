import { createClient } from '@supabase/supabase-js';

export const MAX_STAMPS = 5; // 5 lavados pagados desbloquean el 6.º gratis
export const TTL_MS = 90 * 1000; // El código QR vive 90 segundos

/**
 * Crea un cliente de Supabase exclusivo del lado del servidor usando
 * `SUPABASE_SERVICE_ROLE_KEY`. Falla explícitamente si faltan credenciales.
 */
export function supabaseServer() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !url.startsWith('https://')) {
    throw new Error(
      'Configuración inválida: falta NEXT_PUBLIC_SUPABASE_URL (debe iniciar con https://).'
    );
  }

  if (!serviceRoleKey) {
    throw new Error(
      'Configuración inválida: falta SUPABASE_SERVICE_ROLE_KEY en las variables de entorno del servidor.'
    );
  }

  return createClient(url, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}
