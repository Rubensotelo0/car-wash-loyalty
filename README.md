# Car Wash La Carpita · Programa de Lealtad

Aplicación web full-stack para gestionar el programa de lealtad del autolavado a domicilio **Car Wash La Carpita**. Cada vehículo del cliente acumula **5 lavados pagados** y desbloquea el **6.º lavado gratis** mediante códigos QR dinámicos de un solo uso (vigencia de **90 segundos**).

- **Repositorio:** https://github.com/Rubensotelo0/car-wash-loyalty
- **Stack principal:** Next.js 14.2.5 (App Router), React 18, Supabase (`@supabase/supabase-js`), `html5-qrcode`, `qrcode.react`, `@phosphor-icons/react`.

---

## 1. Arquitectura general

El proyecto es un **monolito full-stack sobre Next.js App Router** sin backend separado ni ORM. Toda la lógica de interfaz reside en Client Components (`'use client'`) y toda la comunicación con PostgreSQL (Supabase) pasa por Route Handlers en `app/api/`.

```mermaid
flowchart LR
  subgraph Browser["Cliente / Operador (Browser)"]
    UI_C["/ (Tarjeta cliente + Scanner QR)"]
    UI_O["/operador (Panel + Generador QR)"]
    UI_P["/paquetes y /qr-paquetes"]
    Storage["lib/storage.js\nlocalStorage + sessionStorage\n+ Cookie + IndexedDB"]
  end

  subgraph NextServer["Next.js Server (app/api/*)"]
    API_Op["/api/operador/*\n(login, logout, verificar)"]
    API_Code["/api/generar-codigo\n/api/anular-codigo\n/api/validar-codigo"]
    API_Card["/api/tarjeta\n/api/agregar-carro\n/api/sumar-sello\n/api/deshacer-sello\n/api/canjear-premio"]
    SBClient["lib/supabaseClient.js\nsupabaseServer()"]
  end

  subgraph Supabase["Supabase (PostgreSQL)"]
    T_Cust["customers\nPK: (phone, plate)"]
    T_Codes["codes\nPK: token"]
    T_Ops["operators\nPK: id, UNIQUE: phone"]
  end

  UI_C <--> Storage
  UI_C --> API_Code
  UI_C --> API_Card
  UI_O --> API_Op
  UI_O --> API_Code
  UI_O --> API_Card

  API_Op --> SBClient
  API_Code --> SBClient
  API_Card --> SBClient
  SBClient --> T_Cust
  SBClient --> T_Codes
  SBClient --> T_Ops
```

### Decisiones técnicas clave
1. **Identificación sin SMS:** El cliente no usa contraseña ni OTP. Su cuenta es su teléfono de 10 dígitos y cada vehículo se identifica con `plate` (texto libre normalizado a mayúsculas).
2. **Persistencia resiliente en móviles (`lib/storage.js`):** Para evitar que Safari en iOS pierda la sesión del cliente entre visitas, el teléfono se replica en **4 capas**: `localStorage`, `sessionStorage`, cookie `carwash_phone` (365 días, también escrita vía `Set-Cookie` desde API) e `IndexedDB` (`CarWashLoyaltyDB`, store `session`).
3. **Sin caché en API:** Todos los Route Handlers declaran `export const dynamic = 'force-dynamic'` (y `validar-codigo` / `tarjeta` envían headers `Cache-Control: no-store`) para evitar lecturas obsoletas de sellos o códigos.
4. **Constantes de dominio centralizadas en `lib/supabaseClient.js`:**
   - `MAX_STAMPS = 5` (sellos necesarios para liberar el 6.º lavado gratis).
   - `TTL_MS = 90 * 1000` (tiempo de vida de cada token en milisegundos).

---

## 2. Estructura de carpetas y archivos

```text
car-wash-loyalty/
├── app/                          # App Router de Next.js (páginas, estilos y API)
│   ├── layout.js                 # RootLayout: metadatos PWA/iOS (appleWebApp, viewport) y lang="es"
│   ├── globals.css               # Hoja de estilos global (tema oscuro/neón agua, responsive móvil)
│   ├── page.js                   # Ruta "/" — Tarjeta del cliente, selector de vehículos y escáner QR
│   ├── operador/
│   │   └── page.js               # Ruta "/operador" — Login, generador QR (90s) y gestión de clientes
│   ├── paquetes/
│   │   └── page.js               # Ruta "/paquetes" — Catálogo comercial (Express, Premium, Premium Plus)
│   ├── qr-paquetes/
│   │   └── page.js               # Ruta "/qr-paquetes" — Generador y descarga (PNG/SVG) del QR a /paquetes
│   └── api/                      # Route Handlers del servidor (Node/Next.js)
│       ├── tarjeta/route.js      # GET: consulta vehículos/sellos por teléfono (o teléfono + placa)
│       ├── agregar-carro/route.js# POST: registra un nuevo vehículo con 0 sellos
│       ├── generar-codigo/route.js# POST: crea un token único de un solo uso en `codes`
│       ├── anular-codigo/route.js# POST: invalida un token activo (`used = true`)
│       ├── validar-codigo/route.js# GET: valida vigencia/uso; POST: consume token y suma +1 sello
│       ├── sumar-sello/route.js  # POST: suma +1 sello manual desde operador (tope MAX_STAMPS)
│       ├── deshacer-sello/route.js# POST: resta -1 sello (mínimo 0)
│       ├── canjear-premio/route.js# POST: reinicia `stamps = 0` tras confirmar canje del 6.º lavado
│       └── operador/
│           ├── login/route.js    # POST: autentica contra `operators` y emite cookie `operator_session`
│           ├── logout/route.js   # POST: expira la cookie `operator_session`
│           └── verificar/route.js# GET: valida si la cookie `operator_session` corresponde a operador activo
├── lib/                          # Utilidades compartidas cliente/servidor
│   ├── supabaseClient.js         # Fábrica `supabaseServer()` + constantes `MAX_STAMPS` y `TTL_MS`
│   └── storage.js                # Persistencia multi-capa del teléfono del cliente en el navegador
├── public/
│   └── images/                   # Activos estáticos usados en "/" y "/paquetes"
│       ├── espuma.jpg            # Hero de la tarjeta del cliente (`/`)
│       ├── acabado.jpg           # Hero del catálogo de paquetes (`/paquetes`)
│       └── productos.jpg         # Sección de químicos profesionales (`/paquetes`)
├── supabase/                     # Scripts SQL de esquema y migración para Supabase
│   ├── schema.sql                # Esquema base (`customers`, `codes`, índice y RLS desactivado)
│   ├── schema_operadores.sql     # Tabla `operators`, política SELECT y usuario operador inicial
│   └── migracion_placas.sql      # Migración desde esquema antiguo (solo `phone`) a PK `(phone, plate)`
├── .claude/ y .codex/            # Configuración/skills auxiliares de asistentes de desarrollo (no runtime)
├── PRODUCT.md                    # Definición de producto, marca y restricciones de negocio
├── next.config.js                # Configuración de Next.js (objeto vacío por defecto)
├── package.json                  # Dependencias y scripts (`dev`, `build`, `start`)
└── .gitignore                    # Excluye `node_modules`, `.next` y `.env.local`
```

---

## 3. Cómo funciona el sistema (Flujos end-to-end)

### A. Emisión y consumo de sellos (`/` y `/operador`)
1. El operador inicia sesión en `/operador` (`POST /api/operador/login`) y presiona **Generar código QR**.
2. `POST /api/generar-codigo` genera un token alfanumérico (`XXXX-YYYY`) con `randToken()` y lo inserta en `codes` con `used = false` y `created_at = now()`.
3. `/operador` renderiza un `QRCodeSVG` apuntando a `<origin>/?code=<TOKEN>` y arranca un temporizador de **90 segundos** (con opción de autorrotación cada 90s). Si se equivoca, puede invalidarlo con `POST /api/anular-codigo`.
4. El cliente escanea el QR con la cámara nativa (abriendo `/?code=<TOKEN>`), con el escáner integrado en `/` (`Html5Qrcode`), o teclea el código manualmente.
5. La vista cliente llama a `GET /api/validar-codigo?token=...` para verificar que exista (`404`), no haya sido usado (`409`) y no supere `TTL_MS` (`410`).
6. Una vez autenticado por celular, el cliente elige uno de sus vehículos existentes o crea uno nuevo y confirma. `POST /api/validar-codigo` ejecuta:
   - Marca el código como usado de forma condicional (`.update({ used: true, used_by: cleanPhone }).eq('token', cleanToken).eq('used', false).select()`) para prevenir doble canje concurrente.
   - Lee `customers` por `(phone, plate)` y hace `upsert` incrementando `stamps` hasta un máximo de `5`.
   - Devuelve `{ ok: true, stamps, plate }`, actualiza la UI de forma inmediata y resincroniza con `GET /api/tarjeta`.

### B. Administración de tarjetas desde `/operador`
- **Búsqueda:** `GET /api/tarjeta?phone=...` devuelve el arreglo `cars` ordenado por `created_at`.
- **Corrección / Soporte:** el operador puede agregar un vehículo (`POST /api/agregar-carro`), sumar un sello manual (`POST /api/sumar-sello`), restar uno por error (`POST /api/deshacer-sello`) o canjear el premio (`POST /api/canjear-premio`, que exige confirmación verbal en UI y resetea `stamps` a `0`).

### C. Flujo comercial (`/paquetes` y `/qr-paquetes`)
- `/paquetes` muestra los paquetes (`Express` \$300, `Premium` \$550, `Premium Plus` \$950) con enlaces directos a WhatsApp y llamada telefónica.
- `/qr-paquetes` genera el QR de `<origin>/paquetes` y permite descargarlo en **PNG** (canvas 600 px) o **SVG** para impresión/difusión.

---

## 4. Modelo de datos (Supabase / PostgreSQL)

| Tabla | Clave Primaria | Columnas principales | Notas |
| :--- | :--- | :--- | :--- |
| `customers` | `(phone, plate)` | `phone` (`text`), `plate` (`text`, default `'GENERAL'`), `stamps` (`int`, default `0`), `created_at` | Cada vehículo tiene su propio contador de sellos (`0..5`). RLS desactivado. |
| `codes` | `token` | `token` (`text`), `created_at`, `used` (`bool`), `used_by` (`text`), `used_by_plate` (`text`) | FK `(used_by, used_by_plate) -> customers(phone, plate)`. Índice en `created_at`. RLS desactivado. |
| `operators` | `id` (`uuid`) | `id`, `phone` (`text unique`), `password` (`text`), `name`, `is_active` (`bool`), `created_at` | RLS habilitado con política `SELECT USING (true)`. |

### Orden de ejecución en Supabase (SQL Editor)
1. Proyecto nuevo: ejecuta [`supabase/schema.sql`](supabase/schema.sql) y después [`supabase/schema_operadores.sql`](supabase/schema_operadores.sql).
2. Migración desde esquema antiguo sin columna `plate`: ejecuta [`supabase/migracion_placas.sql`](supabase/migracion_placas.sql) y luego [`supabase/schema_operadores.sql`](supabase/schema_operadores.sql).

---

## 5. Referencia rápida de API (`app/api/`)

| Método y Ruta | Entrada | Respuesta / Efecto |
| :--- | :--- | :--- |
| `GET /api/tarjeta` | Query `phone`, opcional `plate` | Devuelve `{ phone, cars }` o `{ phone, plate, stamps }` y fija cookie `carwash_phone`. |
| `POST /api/agregar-carro` | JSON `{ phone, plate }` | Upsert en `customers` con `stamps: 0` y fija cookie `carwash_phone`. |
| `POST /api/generar-codigo` | — | Inserta nuevo token en `codes` (`used: false`) y retorna `{ token, created_at }`. |
| `POST /api/anular-codigo` | JSON `{ token }` | Marca `used = true` si aún no estaba usado. |
| `GET /api/validar-codigo` | Query `token` | Verifica existencia, `used === false` y edad `<= 90s`. |
| `POST /api/validar-codigo` | JSON `{ token, phone, plate }` | Consume token y suma `+1` sello en `customers` (máx. 5). |
| `POST /api/sumar-sello` | JSON `{ phone, plate }` | Incrementa `+1` sello manualmente (máx. 5). |
| `POST /api/deshacer-sello` | JSON `{ phone, plate }` | Decrementa `-1` sello manualmente (mín. 0). |
| `POST /api/canjear-premio` | JSON `{ phone, plate }` | Reinicia `stamps = 0` para ese vehículo. |
| `POST /api/operador/login` | JSON `{ phone, password }` | Valida en `operators` (`is_active = true`) y fija cookie `operator_session`. |
| `POST /api/operador/logout` | — | Expira `operator_session` (`maxAge: 0`). |
| `GET /api/operador/verificar` | Cookie `operator_session` | Retorna `{ authenticated: true, operator }` o `{ authenticated: false }`. |

---

## 6. Guía de arranque y flujo Git para el auditor

### A. Flujo Git recomendado
```bash
# Clonar el repositorio oficial e ingresar a la carpeta
git clone https://github.com/Rubensotelo0/car-wash-loyalty.git
cd car-wash-loyalty

# Revisar estado, ramas e historial
git status
git branch -a
git log -n 10 --oneline

# Trabajar en una rama dedicada para auditoría o mejoras
git checkout -b audit/revision-inicial
```

Para entregar cambios:
```bash
git status
git diff
git add <archivos>
git commit -m "fix/docs: descripción breve del cambio"
git push -u origin audit/revision-inicial
```

### B. Variables de entorno (`.env.local`)
El repositorio no incluye `.env.local.example`. Crea `.env.local` en la raíz con las credenciales de **Supabase -> Settings -> API**:

```env
NEXT_PUBLIC_SUPABASE_URL=https://tu-proyecto.supabase.co
SUPABASE_SERVICE_ROLE_KEY=tu-service-role-key
```

> `lib/supabaseClient.js` también acepta `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` o `NEXT_PUBLIC_SUPABASE_ANON_KEY`, y si ninguna es válida recurre a constantes hardcoded (`FALLBACK_URL` y `FALLBACK_KEY`).

### C. Instalación y verificación local
```bash
npm install
npm run dev      # Servidor de desarrollo en http://localhost:3000
npm run build    # Compilación de producción (Next.js)
npm run start    # Servidor de producción
```

> Nota: `package.json` no define scripts de `lint` ni de pruebas automatizadas (`test`).

---

## 7. Hallazgos técnicos y puntos prioritarios de auditoría

Los siguientes puntos fueron verificados directamente en el código y representan la deuda técnica prioritaria a revisar:

1. **Endpoints administrativos sin verificación de sesión en servidor (Crítico):**
   - `/api/generar-codigo`, `/api/anular-codigo`, `/api/sumar-sello`, `/api/deshacer-sello` y `/api/canjear-premio` no validan la cookie `operator_session` ni token alguno en el backend; la protección actual es únicamente de interfaz en `/operador`.
2. **Autenticación y sesión de operador débil (Alto):**
   - `app/api/operador/login/route.js` compara `operator.password` en **texto plano** (sin hash como `bcrypt`/`argon2`) y guarda el número telefónico sin firmar en la cookie `operator_session` con `httpOnly: false`.
   - `supabase/schema_operadores.sql` incluye una cuenta semilla con contraseña por defecto (`5512345678` / `admin123`) y una política RLS `FOR SELECT USING (true)` sobre `operators`.
3. **Credenciales de respaldo hardcoded (Alto):**
   - `lib/supabaseClient.js` contiene `FALLBACK_URL` y `FALLBACK_KEY` directamente en código fuente; si falla la lectura de `.env`, la app opera contra ese proyecto de respaldo.
4. **Integridad y atomicidad en base de datos (Medio):**
   - En `POST /api/validar-codigo`: se actualiza `codes.used_by` pero **no** `codes.used_by_plate` (a pesar de que la columna y FK existen en `schema.sql`), y si fallara el `upsert` en `customers`, el código quedaría marcado como usado sin haberse sumado el sello.
   - `POST /api/agregar-carro` y `POST /api/canjear-premio` usan `upsert({ ..., stamps: 0 })`: si se llamara `/api/agregar-carro` con una placa ya existente, sobrescribiría sus sellos a `0`.
   - En `supabase/schema.sql`, `customers` y `codes` tienen RLS desactivado (`disable row level security`).
5. **Calidad y DX (Bajo):**
   - Falta `.env.local.example`, `manifest.json` para instalación PWA completa y una suite mínima de pruebas para los Route Handlers.
