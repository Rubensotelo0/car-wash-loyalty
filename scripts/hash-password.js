import { hashPassword } from '../lib/operatorAuth.js';

const plain = process.argv[2];

if (!plain) {
  console.error('Uso: node scripts/hash-password.js "<contraseña>"');
  process.exit(1);
}

const hashed = hashPassword(plain);

console.log('Hash generado:');
console.log(hashed);
console.log('\nSQL de ejemplo para Supabase:');
console.log(
  `INSERT INTO public.operators (phone, password, name, is_active)\n` +
    `VALUES ('5512345678', '${hashed}', 'Operador Principal', true)\n` +
    `ON CONFLICT (phone) DO UPDATE SET password = EXCLUDED.password, is_active = true;`
);
