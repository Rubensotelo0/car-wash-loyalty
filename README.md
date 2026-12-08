# La Carpita · Programa de Lealtad

Aplicación web de tarjeta de lealtad por vehículo para autolavado a domicilio (**5 lavados pagados = 6.º gratis**).

- **Stack:** Next.js 14 (App Router), React 18, Supabase (`@supabase/supabase-js`), `html5-qrcode`, `qrcode.react`, `@phosphor-icons/react`.
- **Alcance actual:** Tarjeta digital por teléfono + placa (`/`), panel de operador con autenticación (`/operador`), catálogo de paquetes (`/paquetes`) y generador de QR de paquetes (`/qr-paquetes`).

---

## 1. Flujo Git para el auditor

El proyecto se gestiona en Git. Para iniciar la auditoría sin alterar la rama principal:

```bash
# 1. Clonar el repositorio e ingresar al proyecto
git clone https://github.com/Rubensotelo0/car-wash-loyalty.git
cd car-wash-loyalty

# 2. Revisar estado, ramas e historial reciente
git status
git branch -a
git log -n 10 --oneline

# 3. Crear una rama dedicada para auditoría / correcciones
git checkout -b audit/revision-inicial
```

Al finalizar cambios:

```bash
git status
git diff
git add README.md   # o los archivos modificados
git commit -m "docs: actualiza guía de auditoría"
git push -u origin audit/revision-inicial
```

> **Nota:** Nunca hagas commit de `.env.local` (ya está excluido en `.gitignore`).

---

## 2. Base de datos (Supabase)

1. Crea un proyecto en [Supabase](https://supabase.com).
2. En **SQL Editor -> New query**, ejecuta en orden:
   - [`supabase/schema.sql`](supabase/schema.sql): crea las tablas `customers` (`PK (phone, plate)`) y `codes` (`token`, `used`, `used_by`, `used_by_plate`), y desactiva RLS.
   - [`supabase/schema_operadores.sql`](supabase/schema_operadores.sql): crea la tabla `operators` e inserta un operador inicial (`5512345678` / `admin123` — **cambiar antes de producción**).
   - *(Solo si migras una BD antigua sin columna `plate`)*: [`supabase/migracion_placas.sql`](supabase/migracion_placas.sql).

---

## 3. Variables de entorno

No existe `.env.local.example` en el repositorio; crea `.env.local` en la raíz con las credenciales de **Project Settings -> API** de Supabase:

```env
NEXT_PUBLIC_SUPABASE_URL=https://tu-proyecto.supabase.co
SUPABASE_SERVICE_ROLE_KEY=tu-service-role-key
```

> **Importante para auditoría:** [`lib/supabaseClient.js`](lib/supabaseClient.js) incluye una URL y una llave pública de respaldo (`FALLBACK_URL` / `FALLBACK_KEY`) cuando no detecta variables de entorno válidas. Verifica que en producción estén configuradas las variables reales y evalúa retirar el fallback.

---

## 4. Instalación, ejecución y build

```bash
npm install
npm run dev      # Entorno local en http://localhost:3000
```

Validación de compilación para producción:

```bash
npm run build
npm run start
```

> Actualmente `package.json` no define scripts de `lint` ni pruebas automatizadas (`test`).

---

## 5. Mapa de rutas y API

### Pantallas (`app/`)
| Ruta | Archivo | Descripción |
| :--- | :--- | :--- |
| `/` | [`app/page.js`](app/page.js) | Tarjeta del cliente: alta por celular, gestión de placas, escáner QR (`html5-qrcode`) o ingreso manual de código. |
| `/operador` | [`app/operador/page.js`](app/operador/page.js) | Login de operador, generación de códigos/QR de un solo uso (TTL 90s), búsqueda de cliente y gestión de sellos/canjes. |
| `/paquetes` | [`app/paquetes/page.js`](app/paquetes/page.js) | Catálogo comercial y enlaces a WhatsApp. |
| `/qr-paquetes` | [`app/qr-paquetes/page.js`](app/qr-paquetes/page.js) | Descarga en PNG/SVG del QR que apunta a `/paquetes`. |

### Endpoints (`app/api/`)
- **Cliente y códigos:**
  - `GET /api/tarjeta?phone=...&plate=...` — consulta tarjetas/vehículos del cliente y persiste cookie `carwash_phone`.
  - `POST /api/agregar-carro` — registra una placa (`stamps = 0`) para un teléfono.
  - `GET /api/validar-codigo?token=...` — valida existencia, uso previo y vigencia (90s).
  - `POST /api/validar-codigo` — marca el código como usado y suma 1 sello (máximo 5).
- **Operador (panel):**
  - `POST /api/operador/login`, `POST /api/operador/logout`, `GET /api/operador/verificar` — manejo de sesión mediante cookie `operator_session`.
  - `POST /api/generar-codigo`, `POST /api/anular-codigo` — emisión y anulación de tokens temporales.
  - `POST /api/sumar-sello`, `POST /api/deshacer-sello`, `POST /api/canjear-premio` — ajustes manuales y reinicio de sellos al canjear.

---

## 6. Puntos clave para continuar la auditoría

1. **Autorización en backend:** Los endpoints de operador (`/api/generar-codigo`, `/api/anular-codigo`, `/api/sumar-sello`, `/api/deshacer-sello`, `/api/canjear-premio`) no validan la cookie `operator_session` en el servidor.
2. **Manejo de sesión y contraseñas:** `operator_session` se emite con `httpOnly: false` guardando el teléfono en texto plano, y `operators.password` se compara en texto plano sin hashing (`bcrypt`/`scrypt`).
3. **Configuración de Supabase:** `customers` y `codes` tienen RLS desactivado; `operators` tiene una política `SELECT USING (true)` y credencial de ejemplo en [`supabase/schema_operadores.sql`](supabase/schema_operadores.sql). Además, [`lib/supabaseClient.js`](lib/supabaseClient.js) contiene llaves de fallback en código fuente.
4. **Trazabilidad de placa en `codes`:** La columna `used_by_plate` existe en el esquema SQL, pero `POST /api/validar-codigo` actualmente solo registra `used_by`.
5. **Pendientes sugeridos:** Agregar `.env.local.example`, definir suite mínima de pruebas y validar manifiesto PWA (`manifest.json`) si se requiere instalación móvil completa.
