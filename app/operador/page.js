'use client';
import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { QRCodeSVG } from 'qrcode.react';
import { Drop, Gift } from '@phosphor-icons/react';

const MAX_STAMPS = 5;
const TTL_MS = 90 * 1000;
const OPERATOR_CACHE_KEY = 'lacarpita_operator_session_cache_v1';
const CUSTOMER_CACHE_KEY = 'lacarpita_operator_customer_cache_v1';

function readJsonCache(key) {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeJsonCache(key, value) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignorar errores de cuota o modo privado
  }
}

function removeCache(key) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Ignorar errores de almacenamiento
  }
}

export default function OperadorPage() {
  const router = useRouter();
  // Autenticación de Operador
  const [authChecking, setAuthChecking] = useState(true);
  const [operator, setOperator] = useState(null);
  const [loginPhone, setLoginPhone] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginError, setLoginError] = useState(null);
  const [loginLoading, setLoginLoading] = useState(false);

  // Estado de red y caché offline
  const [isOnline, setIsOnline] = useState(true);
  const [customerCacheMeta, setCustomerCacheMeta] = useState(null);

  // Estados del Panel Operador
  const [token, setToken] = useState(null);
  const [issuedAt, setIssuedAt] = useState(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [autoRotate, setAutoRotate] = useState(false);
  const [opToast, setOpToast] = useState(null);
  const [origin, setOrigin] = useState('');
  const timerRef = useRef(null);

  const [phoneQuery, setPhoneQuery] = useState('');
  const [customerData, setCustomerData] = useState(null); // { phone, cars: [] }
  const [confirmingPlate, setConfirmingPlate] = useState(null);
  const [actionLoading, setActionLoading] = useState(false);
  const [newPlate, setNewPlate] = useState('');
  const [igUsernameInput, setIgUsernameInput] = useState('');

  // Estados de Recordatorios SMS e Instagram
  const [reminderStats, setReminderStats] = useState(null);
  const [reminderLoading, setReminderLoading] = useState(false);
  const [confirmingCampaign, setConfirmingCampaign] = useState(false);
  const [reminderToast, setReminderToast] = useState(null);

  function clearSessionAndCaches(message = null) {
    removeCache(OPERATOR_CACHE_KEY);
    removeCache(CUSTOMER_CACHE_KEY);
    setOperator(null);
    setToken(null);
    setIssuedAt(null);
    setSecondsLeft(0);
    setAutoRotate(false);
    setCustomerData(null);
    setCustomerCacheMeta(null);
    setConfirmingPlate(null);
    setOpToast(null);
    setReminderStats(null);
    setConfirmingCampaign(false);
    setReminderToast(null);
    if (message) {
      setLoginError(message);
    }
  }

  function updateCustomerAndCache(nextCustomerData) {
    const nowIso = new Date().toISOString();
    setCustomerData(nextCustomerData);
    setCustomerCacheMeta({ cachedAt: nowIso, fromCache: false });
    writeJsonCache(CUSTOMER_CACHE_KEY, {
      ...nextCustomerData,
      cachedAt: nowIso,
    });
  }

  // Monitoreo de red (online / offline)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const initialOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
    setIsOnline(initialOnline);
    if (!initialOnline) {
      setAutoRotate(false);
    }

    const handleOnline = () => {
      setIsOnline(true);
    };
    const handleOffline = () => {
      setIsOnline(false);
      setAutoRotate(false);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // 1. Verificar sesión existente del operador (con respaldo en caché local si no hay red)
  useEffect(() => {
    async function checkAuth() {
      const cachedOperator = readJsonCache(OPERATOR_CACHE_KEY);

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        if (cachedOperator && cachedOperator.phone) {
          setOperator(cachedOperator);
        }
        setAuthChecking(false);
        return;
      }

      try {
        const res = await fetch('/api/operador/verificar', { cache: 'no-store' });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.authenticated && data.operator) {
          setOperator(data.operator);
          writeJsonCache(OPERATOR_CACHE_KEY, data.operator);
        } else if (res.status === 401 || data.authenticated === false) {
          removeCache(OPERATOR_CACHE_KEY);
          removeCache(CUSTOMER_CACHE_KEY);
          setOperator(null);
        }
      } catch (err) {
        console.error('Error al verificar sesión:', err);
        setIsOnline(false);
        setAutoRotate(false);
        if (cachedOperator && cachedOperator.phone) {
          setOperator(cachedOperator);
        }
      } finally {
        setAuthChecking(false);
      }
    }
    checkAuth();
  }, []);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setOrigin(window.location.origin);
    }
  }, []);

  useEffect(() => {
    timerRef.current = setInterval(() => {
      if (!issuedAt) return;
      const remaining = Math.max(0, TTL_MS - (Date.now() - issuedAt));
      const secs = Math.ceil(remaining / 1000);
      setSecondsLeft(secs);

      if (remaining <= 0) {
        if (autoRotate && isOnline && (typeof navigator === 'undefined' || navigator.onLine)) {
          generar(true);
        } else {
          setToken(null);
          setIssuedAt(null);
        }
      }
    }, 250);
    return () => clearInterval(timerRef.current);
  }, [issuedAt, autoRotate, isOnline]);

  async function handleLogin(e) {
    e.preventDefault();
    if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      setLoginError('Sin conexión a internet. Conéctate para iniciar sesión.');
      return;
    }

    setLoginError(null);
    setLoginLoading(true);

    const clean = loginPhone.replace(/\D/g, '');
    if (clean.length < 10) {
      setLoginError('Ingresa los 10 dígitos de tu número celular.');
      setLoginLoading(false);
      return;
    }
    if (!loginPassword.trim()) {
      setLoginError('Ingresa tu contraseña de operador.');
      setLoginLoading(false);
      return;
    }

    try {
      const res = await fetch('/api/operador/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: clean, password: loginPassword }),
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok || !data.operator) {
        setLoginError(data.error || 'Credenciales inválidas.');
        return;
      }

      setOperator(data.operator);
      writeJsonCache(OPERATOR_CACHE_KEY, data.operator);
      setLoginPhone('');
      setLoginPassword('');
    } catch (err) {
      console.error('Error login:', err);
      setLoginError('Error de conexión con el servidor.');
    } finally {
      setLoginLoading(false);
    }
  }

  async function handleLogout() {
    try {
      if (isOnline && (typeof navigator === 'undefined' || navigator.onLine)) {
        await fetch('/api/operador/logout', { method: 'POST' });
      }
    } catch (err) {
      console.error('Error logout:', err);
    } finally {
      clearSessionAndCaches(null);
    }
  }

  async function generar(isAuto = false) {
    if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      setAutoRotate(false);
      setOpToast({ msg: 'Sin conexión: no puedes generar códigos en modo lectura.', kind: 'warn' });
      return;
    }

    try {
      setActionLoading(true);
      setOpToast(null);
      const res = await fetch('/api/generar-codigo', { method: 'POST' });

      if (res.status === 401) {
        clearSessionAndCaches('Tu sesión expiró. Inicia sesión nuevamente.');
        return;
      }

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.token) {
        setOpToast({
          msg: data.error || 'No se pudo generar el código.',
          kind: 'err',
        });
        return;
      }

      setToken(data.token);
      setIssuedAt(Date.now());
      setSecondsLeft(90);
      if (!isAuto) {
        setOpToast({ msg: '✅ Código QR generado. Listo para que el cliente lo escanee.', kind: '' });
      }
    } catch (err) {
      console.error('Error al generar código:', err);
      setOpToast({ msg: 'Error de conexión con el servidor al generar código.', kind: 'err' });
    } finally {
      setActionLoading(false);
    }
  }

  async function anular() {
    if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      setOpToast({ msg: 'Sin conexión: no puedes anular códigos en modo lectura.', kind: 'warn' });
      return;
    }
    if (!token) {
      setOpToast({ msg: 'No hay código activo.', kind: 'warn' });
      return;
    }

    try {
      setActionLoading(true);
      const res = await fetch('/api/anular-codigo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      });

      if (res.status === 401) {
        clearSessionAndCaches('Tu sesión expiró. Inicia sesión nuevamente.');
        return;
      }

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setOpToast({ msg: data.error || 'No se pudo anular el código.', kind: 'err' });
        return;
      }

      setToken(null);
      setIssuedAt(null);
      setOpToast({ msg: 'Código anulado.', kind: 'warn' });
    } catch (err) {
      console.error('Error al anular:', err);
      setOpToast({ msg: 'Error de conexión al anular el código.', kind: 'err' });
    } finally {
      setActionLoading(false);
    }
  }

  function loadCustomerFromCache(digits) {
    const cached = readJsonCache(CUSTOMER_CACHE_KEY);
    if (cached && cached.phone === digits) {
      setCustomerData({ phone: cached.phone, cars: cached.cars || [] });
      setCustomerCacheMeta({ cachedAt: cached.cachedAt || null, fromCache: true });
      setConfirmingPlate(null);
      setNewPlate('');
      setOpToast({
        msg: 'Modo sin conexión: mostrando la última tarjeta guardada en caché local.',
        kind: 'warn',
      });
      return true;
    }
    setOpToast({
      msg: 'Sin conexión. Solo está disponible en caché el último cliente consultado.',
      kind: 'err',
    });
    return false;
  }

  async function buscarCliente() {
    const digits = phoneQuery.replace(/\D/g, '');
    if (digits.length < 10) {
      setOpToast({ msg: 'Escribe los 10 dígitos del número celular.', kind: 'err' });
      return;
    }

    if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      loadCustomerFromCache(digits);
      return;
    }

    try {
      setActionLoading(true);
      const res = await fetch(`/api/tarjeta?phone=${digits}&_t=${Date.now()}`, {
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache', Pragma: 'no-cache' },
      });

      if (res.status === 401) {
        clearSessionAndCaches('Tu sesión expiró. Inicia sesión nuevamente.');
        return;
      }

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setOpToast({ msg: data.error || 'No se pudo consultar la tarjeta.', kind: 'err' });
        return;
      }

      updateCustomerAndCache({ phone: data.phone || digits, cars: data.cars || [] });
      setConfirmingPlate(null);
      setOpToast(null);
      setNewPlate('');
    } catch (err) {
      console.error('Error al buscar:', err);
      setIsOnline(false);
      setAutoRotate(false);
      loadCustomerFromCache(digits);
    } finally {
      setActionLoading(false);
    }
  }

  async function sumarSelloManual(plate) {
    if (!customerData) return;
    if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      setOpToast({ msg: 'Sin conexión: acción bloqueada en modo lectura.', kind: 'warn' });
      return;
    }

    try {
      setActionLoading(true);
      const res = await fetch('/api/sumar-sello', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: customerData.phone, plate }),
      });

      if (res.status === 401) {
        clearSessionAndCaches('Tu sesión expiró. Inicia sesión nuevamente.');
        return;
      }

      const data = await res.json().catch(() => ({}));
      if (!res.ok || typeof data.stamps !== 'number') {
        setOpToast({ msg: data.error || 'No se pudo sumar el sello.', kind: 'err' });
        return;
      }

      const updatedCars = customerData.cars.map((c) =>
        c.plate === plate ? { ...c, stamps: data.stamps } : c
      );
      updateCustomerAndCache({ ...customerData, cars: updatedCars });
      setOpToast({ msg: `✅ Sello manual sumado al vehículo "${plate}".`, kind: '' });
    } catch (err) {
      console.error('Error al sumar sello:', err);
      setOpToast({ msg: 'Error de conexión al sumar sello.', kind: 'err' });
    } finally {
      setActionLoading(false);
    }
  }

  async function deshacer(plate) {
    if (!customerData) return;
    if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      setOpToast({ msg: 'Sin conexión: acción bloqueada en modo lectura.', kind: 'warn' });
      return;
    }

    try {
      setActionLoading(true);
      const res = await fetch('/api/deshacer-sello', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: customerData.phone, plate }),
      });

      if (res.status === 401) {
        clearSessionAndCaches('Tu sesión expiró. Inicia sesión nuevamente.');
        return;
      }

      const data = await res.json().catch(() => ({}));
      if (!res.ok || typeof data.stamps !== 'number') {
        setOpToast({ msg: data.error || 'No se pudo deshacer el sello.', kind: 'err' });
        return;
      }

      const updatedCars = customerData.cars.map((c) =>
        c.plate === plate ? { ...c, stamps: data.stamps } : c
      );
      updateCustomerAndCache({ ...customerData, cars: updatedCars });
      setOpToast({ msg: `Sello deshecho en vehículo "${plate}".`, kind: 'warn' });
    } catch (err) {
      console.error('Error al deshacer sello:', err);
      setOpToast({ msg: 'Error de conexión al deshacer sello.', kind: 'err' });
    } finally {
      setActionLoading(false);
    }
  }

  async function confirmarCanje(plate) {
    if (!customerData) return;
    if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      setOpToast({ msg: 'Sin conexión: acción bloqueada en modo lectura.', kind: 'warn' });
      return;
    }

    try {
      setActionLoading(true);
      const res = await fetch('/api/canjear-premio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: customerData.phone, plate }),
      });

      if (res.status === 401) {
        clearSessionAndCaches('Tu sesión expiró. Inicia sesión nuevamente.');
        return;
      }

      const data = await res.json().catch(() => ({}));
      if (!res.ok || typeof data.stamps !== 'number') {
        setOpToast({ msg: data.error || 'No se pudo canjear el premio.', kind: 'err' });
        return;
      }

      const updatedCars = customerData.cars.map((c) =>
        c.plate === plate ? { ...c, stamps: data.stamps } : c
      );
      updateCustomerAndCache({ ...customerData, cars: updatedCars });
      setConfirmingPlate(null);
      setOpToast({ msg: `🎉 ¡Premio canjeado con éxito para "${plate}"! Tarjeta reseteada.`, kind: '' });
    } catch (err) {
      console.error('Error al canjear premio:', err);
      setOpToast({ msg: 'Error de conexión al canjear premio.', kind: 'err' });
    } finally {
      setActionLoading(false);
    }
  }

  async function handleAgregarCarro(e) {
    e.preventDefault();
    if (!newPlate.trim() || !customerData) return;
    if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      setOpToast({ msg: 'Sin conexión: acción bloqueada en modo lectura.', kind: 'warn' });
      return;
    }

    const upperPlate = newPlate.trim().replace(/\s+/g, ' ').toUpperCase();

    if (customerData.cars && customerData.cars.find((c) => c.plate === upperPlate)) {
      setOpToast({ msg: 'Ese vehículo ya está registrado.', kind: 'warn' });
      return;
    }

    try {
      setActionLoading(true);
      const res = await fetch('/api/agregar-carro', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: customerData.phone, plate: upperPlate }),
      });

      if (res.status === 401) {
        clearSessionAndCaches('Tu sesión expiró. Inicia sesión nuevamente.');
        return;
      }

      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        const updated = [
          ...(customerData.cars || []),
          { phone: customerData.phone, plate: data.plate || upperPlate, stamps: 0 },
        ];
        updateCustomerAndCache({ ...customerData, cars: updated });
        setNewPlate('');
        setOpToast({ msg: `✅ Vehículo "${data.plate || upperPlate}" agregado con éxito.`, kind: '' });
      } else {
        setOpToast({ msg: data.error || 'Error al agregar vehículo', kind: 'err' });
      }
    } catch (err) {
      console.error('Error al agregar carro:', err);
      setOpToast({ msg: 'Error al conectar con el servidor.', kind: 'err' });
    } finally {
      setActionLoading(false);
    }
  }

  async function otorgarBonoInstagram(plate) {
    if (!customerData) return;
    if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      setOpToast({ msg: 'Sin conexión: acción bloqueada en modo lectura.', kind: 'warn' });
      return;
    }

    const cleanIg = String(igUsernameInput || '').trim().replace(/^@+/, '').toLowerCase();
    if (!/^[a-z0-9._]{1,30}$/.test(cleanIg)) {
      setOpToast({ msg: 'Escribe el @usuario de Instagram válido del cliente antes de aplicar el bono.', kind: 'warn' });
      return;
    }

    try {
      setActionLoading(true);
      const res = await fetch('/api/operador/bono-instagram', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: customerData.phone, plate, igUsername: cleanIg }),
      });

      if (res.status === 401) {
        clearSessionAndCaches('Tu sesión expiró. Inicia sesión nuevamente.');
        return;
      }

      const data = await res.json().catch(() => ({}));
      if (!res.ok || typeof data.stamps !== 'number') {
        setOpToast({ msg: data.error || 'No se pudo aplicar el bono de Instagram.', kind: 'err' });
        return;
      }

      const savedIg = data.ig_username || `@${cleanIg}`;
      const updatedCars = customerData.cars.map((c) =>
        c.plate === plate
          ? { ...c, stamps: data.stamps, ig_bonus_claimed: true, ig_username: cleanIg }
          : { ...c, ig_bonus_claimed: true, ig_username: cleanIg }
      );
      updateCustomerAndCache({ ...customerData, cars: updatedCars });
      setIgUsernameInput('');
      setOpToast({
        msg: `📸 +1 Sello Instagram (${savedIg}) aplicado a "${plate}".`,
        kind: '',
      });
    } catch (err) {
      console.error('Error al otorgar bono Instagram:', err);
      setOpToast({ msg: 'Error de conexión al aplicar bono Instagram.', kind: 'err' });
    } finally {
      setActionLoading(false);
    }
  }

  async function consultarElegibles() {
    if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      setReminderToast({ msg: 'Sin conexión: requiere internet para consultar elegibles.', kind: 'warn' });
      return;
    }

    try {
      setReminderLoading(true);
      setReminderToast(null);
      const res = await fetch(`/api/operador/recordatorios?_t=${Date.now()}`, {
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache', Pragma: 'no-cache' },
      });

      if (res.status === 401) {
        clearSessionAndCaches('Tu sesión expiró. Inicia sesión nuevamente.');
        return;
      }

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setReminderToast({ msg: data.error || 'No se pudieron consultar los elegibles.', kind: 'err' });
        return;
      }

      setReminderStats(data);
      setConfirmingCampaign(false);
    } catch (err) {
      console.error('Error al consultar elegibles:', err);
      setReminderToast({ msg: 'Error de conexión al consultar elegibles.', kind: 'err' });
    } finally {
      setReminderLoading(false);
    }
  }

  async function enviarSmsPrueba() {
    if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      setReminderToast({ msg: 'Sin conexión: acción bloqueada en modo lectura.', kind: 'warn' });
      return;
    }

    try {
      setReminderLoading(true);
      setReminderToast(null);
      const res = await fetch('/api/operador/recordatorios', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'test' }),
      });

      if (res.status === 401) {
        clearSessionAndCaches('Tu sesión expiró. Inicia sesión nuevamente.');
        return;
      }

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setReminderToast({ msg: data.error || 'No se pudo enviar el SMS de prueba.', kind: 'err' });
        return;
      }

      setReminderToast({
        msg: `✅ SMS de prueba enviado a ${data.to || operator.phone}.`,
        kind: '',
      });
    } catch (err) {
      console.error('Error enviando SMS de prueba:', err);
      setReminderToast({ msg: 'Error de conexión al enviar SMS de prueba.', kind: 'err' });
    } finally {
      setReminderLoading(false);
    }
  }

  async function enviarCampanaRecordatorios() {
    if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      setReminderToast({ msg: 'Sin conexión: acción bloqueada en modo lectura.', kind: 'warn' });
      return;
    }

    try {
      setReminderLoading(true);
      setReminderToast(null);
      const res = await fetch('/api/operador/recordatorios', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'campaign' }),
      });

      if (res.status === 401) {
        clearSessionAndCaches('Tu sesión expiró. Inicia sesión nuevamente.');
        return;
      }

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setReminderToast({ msg: data.error || 'No se pudieron enviar los recordatorios.', kind: 'err' });
        return;
      }

      setConfirmingCampaign(false);
      setReminderToast({
        msg:
          data.sentCount > 0
            ? `📲 Se enviaron ${data.sentCount} recordatorio(s) SMS correctamente.`
            : 'No hubo clientes elegibles para enviar en este momento.',
        kind: data.sentCount > 0 ? '' : 'warn',
      });
      await consultarElegibles();
    } catch (err) {
      console.error('Error enviando campaña:', err);
      setReminderToast({ msg: 'Error de conexión al enviar recordatorios.', kind: 'err' });
    } finally {
      setReminderLoading(false);
    }
  }

  const qrFullUrl = token && origin ? `${origin}/?code=${token}` : token || '';
  const progressPct = issuedAt ? Math.max(0, (secondsLeft / 90) * 100) : 0;
  const offlineLocked = !isOnline;

  // Estado de carga inicial
  if (authChecking) {
    return (
      <div className="wrap operator-page">
        <p className="sub" style={{ textAlign: 'center', marginTop: 40 }}>
          Verificando credenciales de operador...
        </p>
      </div>
    );
  }

  // PANTALLA 1: LOGIN DE OPERADOR (Si no está autenticado)
  if (!operator) {
    return (
      <div className="wrap operator-page">
        {/* Fondo con Burbujas Flotantes */}
        <div className="bubbles-container" aria-hidden="true">
          <div className="bubble" />
          <div className="bubble" />
          <div className="bubble" />
          <div className="bubble" />
          <div className="bubble" />
        </div>

        <div className="brand-header">
          <div className="brand-badge">
            <span>🔒</span> Acceso Restringido <span>⚙️</span>
          </div>
          <h1>La Carpita · Operador</h1>
          <p className="sub">Ingresa con tu número y clave de operador para acceder al panel.</p>
        </div>

        {offlineLocked && (
          <div className="toast warn" role="status" style={{ marginBottom: 16 }}>
            📡 Sin conexión a internet. Necesitas red para iniciar sesión por primera vez.
          </div>
        )}

        <div className="card card-glow">
          <div className="label">
            <span>🛡️</span> Identificación de Operador
          </div>
          <form onSubmit={handleLogin}>
            <input
              type="tel"
              inputMode="numeric"
              placeholder="Número celular (10 dígitos)"
              value={loginPhone}
              onChange={(e) => setLoginPhone(e.target.value)}
              disabled={loginLoading || offlineLocked}
              autoFocus
            />
            <input
              type="password"
              placeholder="Contraseña de operador"
              value={loginPassword}
              onChange={(e) => setLoginPassword(e.target.value)}
              disabled={loginLoading || offlineLocked}
            />
            <button
              type="submit"
              className="btn-primary"
              disabled={loginLoading || offlineLocked}
            >
              {loginLoading ? 'Verificando...' : '🔑 Iniciar Sesión en Panel'}
            </button>
          </form>

          {loginError && (
            <div className="toast err">
              {loginError}
            </div>
          )}
        </div>
      </div>
    );
  }

  // PANTALLA 2: PANEL DE OPERADOR (Autenticado)
  return (
    <div className="wrap operator-page">
      {/* Fondo con Burbujas Flotantes */}
      <div className="bubbles-container" aria-hidden="true">
        <div className="bubble" />
        <div className="bubble" />
        <div className="bubble" />
        <div className="bubble" />
      </div>

      {/* Barra Superior con datos de Operador y Cerrar Sesión */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          background: 'rgba(5, 14, 21, 0.85)',
          border: '1px solid var(--line)',
          borderRadius: '12px',
          padding: '10px 14px',
          marginBottom: 14,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span style={{ fontSize: '14px' }}>👤</span>
          <div>
            <div style={{ fontSize: '13px', fontWeight: 800, color: 'var(--aqua-neon)' }}>
              {operator.name}
            </div>
            <div style={{ fontSize: '11px', color: 'var(--text-dim)' }}>
              Tel: {operator.phone}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="btn-ghost btn-danger"
          style={{ width: 'auto', padding: '6px 12px', fontSize: '12px', margin: 0 }}
        >
          Cerrar sesión
        </button>
      </div>

      {/* Banner visible de modo lectura local sin conexión */}
      {offlineLocked && (
        <div
          className="toast warn"
          role="status"
          style={{ marginBottom: 16, fontWeight: 700 }}
        >
          📡 Sin conexión · Modo lectura local activo. Generar códigos, editar sellos y canjear premios están bloqueados hasta recuperar internet.
        </div>
      )}

      <div className="brand-header">
        <h1>Panel del negocio</h1>
        <p className="sub" style={{ marginBottom: 16 }}>
          Genera un código QR dinámico para el cliente o busca su tarjeta por número telefónico.
        </p>
      </div>

      {/* Acceso Rápido al QR de Paquetes y Promociones */}
      <button
        type="button"
        className="btn-gold"
        onClick={() => router.push('/qr-paquetes')}
        style={{ marginBottom: 20 }}
      >
        📱 Ver y Descargar Código QR de Paquetes
      </button>

      {/* Sección Código QR (Sin marco blanco sobrante) */}
      <div className="card">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 12,
          }}
        >
          <div className="label" style={{ margin: 0 }}>
            <span>⚡</span> Código de este lavado
          </div>
          <label
            style={{
              fontSize: '12px',
              color: 'var(--text-dim)',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              cursor: offlineLocked ? 'not-allowed' : 'pointer',
              opacity: offlineLocked ? 0.55 : 1,
            }}
          >
            <input
              type="checkbox"
              checked={autoRotate}
              disabled={offlineLocked}
              onChange={(e) => {
                if (offlineLocked) return;
                setAutoRotate(e.target.checked);
                if (e.target.checked && !token) generar();
              }}
              style={{ width: 'auto', margin: 0 }}
            />
            Rotar cada 90s auto
          </label>
        </div>

        {token ? (
          <>
            {/* CONTENEDOR LIMPIO: Sin exceso de borde blanco alrededor */}
            <div className="qr-container-clean">
              <div className="qr-box">
                <QRCodeSVG value={qrFullUrl} size={190} bgColor="#FFFFFF" fgColor="#000000" level="M" />
              </div>
            </div>

            <div className="token">{token}</div>

            <div className="timer">
              Vence en <strong>{secondsLeft}s</strong>
              <div
                style={{
                  height: '4px',
                  background: 'rgba(143,226,255,0.15)',
                  borderRadius: '2px',
                  marginTop: '8px',
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    height: '100%',
                    width: `${progressPct}%`,
                    background: secondsLeft > 20 ? 'var(--aqua-neon)' : 'var(--coral)',
                    transition: 'width 0.25s linear',
                  }}
                />
              </div>
            </div>
          </>
        ) : (
          <p className="sub" style={{ textAlign: 'center', padding: '16px 0' }}>
            Sin código activo. Toca el botón para generar el QR del lavado.
          </p>
        )}

        <button
          className="btn-primary"
          onClick={() => generar(false)}
          disabled={actionLoading || offlineLocked}
        >
          {token ? '🔄 Generar nuevo código ahora' : '⚡ Generar código QR'}
        </button>

        {token && (
          <button
            className="btn-ghost btn-danger"
            onClick={anular}
            disabled={actionLoading || offlineLocked}
          >
            Anular código actual
          </button>
        )}

        {opToast && <div className={`toast ${opToast.kind}`}>{opToast.msg}</div>}
      </div>

      {/* Sección Buscar Cliente */}
      <div className="card">
        <div className="label">
          <span>🔍</span> Buscar cliente por teléfono
        </div>
        <input
          inputMode="numeric"
          placeholder="Ej. 55 1234 5678"
          value={phoneQuery}
          onChange={(e) => setPhoneQuery(e.target.value)}
        />
        <button className="btn-primary" onClick={buscarCliente} disabled={actionLoading}>
          {actionLoading ? 'Buscando...' : offlineLocked ? 'Consultar caché local' : 'Buscar tarjetas'}
        </button>

        {customerData && (
          <div style={{ marginTop: '16px', paddingTop: '16px', borderTop: '1px solid var(--line)' }}>
            <div style={{ fontWeight: 800, marginBottom: '6px', color: 'var(--aqua-neon)' }}>
              Vehículos registrados de: {customerData.phone}
            </div>

            {customerCacheMeta?.cachedAt && (
              <div style={{ fontSize: '11.5px', color: 'var(--text-dim)', marginBottom: '12px' }}>
                {customerCacheMeta.fromCache ? '📦 Caché local' : '🕒 Última actualización'}:{' '}
                {new Date(customerCacheMeta.cachedAt).toLocaleString('es-MX')}
              </div>
            )}

            {(!customerData.cars || customerData.cars.length === 0) && (
              <p className="sub">Este cliente aún no tiene vehículos registrados.</p>
            )}

            {customerData.cars &&
              customerData.cars.map((car) => {
                const anyCarClaimedIg = Boolean(
                  customerData.cars.some((c) => c.ig_bonus_claimed === true)
                );
                return (
                <div
                  key={car.plate}
                  style={{
                    background: 'rgba(3, 7, 10, 0.75)',
                    border: '1.5px solid var(--line)',
                    borderRadius: '16px',
                    padding: '16px',
                    marginBottom: '14px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ fontWeight: 800, color: 'var(--aqua-neon)', fontSize: '16px' }}>
                      🚗 {car.plate}
                    </div>
                    <div
                      style={{
                        fontSize: '13px',
                        fontWeight: 800,
                        color: car.stamps >= MAX_STAMPS ? 'var(--gold-light)' : 'var(--aqua-soft)',
                      }}
                    >
                      {car.stamps >= MAX_STAMPS
                        ? '🎉 ¡Lavado gratis listo!'
                        : `${car.stamps}/${MAX_STAMPS} sellos`}
                    </div>
                  </div>

                  {/* 6 Casillas: 5 Gotas + 1 Casilla de Premio Especial */}
                  <div className="stamp-meter" style={{ margin: '14px 0' }}>
                    {Array.from({ length: MAX_STAMPS }).map((_, i) => (
                      <span
                        key={i}
                        className={`stamp ${i < car.stamps ? 'filled' : ''}`}
                        title={`Sello ${i + 1}`}
                      >
                        <Drop size={22} weight={i < car.stamps ? 'fill' : 'regular'} />
                      </span>
                    ))}
                    <span
                      className={`stamp stamp-reward ${car.stamps >= MAX_STAMPS ? 'filled' : ''}`}
                      title="6º Lavado Gratis"
                    >
                      <Gift size={20} weight={car.stamps >= MAX_STAMPS ? 'fill' : 'bold'} />
                    </span>
                  </div>

                  <div className="row" style={{ marginTop: '10px' }}>
                    <button
                      className="btn-primary"
                      onClick={() => sumarSelloManual(car.plate)}
                      disabled={actionLoading || offlineLocked || car.stamps >= MAX_STAMPS}
                    >
                      +1 Sello manual
                    </button>
                    <button
                      className="btn-ghost"
                      onClick={() => deshacer(car.plate)}
                      disabled={actionLoading || offlineLocked || car.stamps === 0}
                    >
                      -1 Deshacer
                    </button>
                  </div>

                  {(() => {
                    const claimedIg = customerData?.cars?.find((c) => c.ig_username)?.ig_username;
                    return (
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '8px',
                          marginTop: '8px',
                          flexWrap: 'wrap',
                        }}
                      >
                        {!anyCarClaimedIg && (
                          <input
                            type="text"
                            placeholder="@usuario_ig"
                            value={igUsernameInput}
                            onChange={(e) =>
                              setIgUsernameInput(e.target.value.replace(/\s+/g, '').toLowerCase())
                            }
                            disabled={actionLoading || offlineLocked || car.stamps >= MAX_STAMPS}
                            style={{
                              flex: '1 1 130px',
                              padding: '8px 10px',
                              fontSize: '12.5px',
                              marginBottom: 0,
                            }}
                          />
                        )}
                        <button
                          type="button"
                          className="btn-ghost"
                          onClick={() => otorgarBonoInstagram(car.plate)}
                          disabled={
                            actionLoading ||
                            offlineLocked ||
                            car.stamps >= MAX_STAMPS ||
                            anyCarClaimedIg ||
                            !igUsernameInput.trim()
                          }
                          style={{
                            padding: '8px 12px',
                            fontSize: '12.5px',
                            marginBottom: 0,
                            flex: '1 1 150px',
                          }}
                        >
                          {anyCarClaimedIg
                            ? `📸 IG aplicado${claimedIg ? ` (@${claimedIg})` : ''}`
                            : '📸 +1 Sello Instagram'}
                        </button>
                      </div>
                    );
                  })()}

                  {car.stamps >= MAX_STAMPS && confirmingPlate !== car.plate && (
                    <div className="reward-banner" style={{ marginTop: 14 }}>
                      <div style={{ fontWeight: 900, color: 'var(--gold-light)' }}>
                        🎉 ¡Lavado gratis disponible!
                      </div>
                      <button
                        className="btn-gold"
                        style={{ marginTop: 10, marginBottom: 0 }}
                        onClick={() => setConfirmingPlate(car.plate)}
                        disabled={actionLoading || offlineLocked}
                      >
                        Canjear lavado gratis
                      </button>
                    </div>
                  )}

                  {confirmingPlate === car.plate && (
                    <div className="reward-banner" style={{ marginTop: 14 }}>
                      Confirma en voz alta con el cliente:
                      <br />
                      <strong>¿Canjear lavado gratis para &quot;{car.plate}&quot;?</strong>
                      <div className="row" style={{ marginTop: 12 }}>
                        <button
                          className="btn-gold"
                          onClick={() => confirmarCanje(car.plate)}
                          disabled={actionLoading || offlineLocked}
                          style={{ marginBottom: 0 }}
                        >
                          Sí, entregar gratis
                        </button>
                        <button
                          className="btn-ghost"
                          onClick={() => setConfirmingPlate(null)}
                          style={{ marginBottom: 0 }}
                        >
                          Cancelar
                        </button>
                      </div>
                    </div>
                  )}
                </div>
                );
              })}

            {/* Formulario para agregar nuevo vehículo al cliente */}
            <form onSubmit={handleAgregarCarro} style={{ marginTop: '16px' }}>
              <div className="label">
                <span>➕</span> Agregar nuevo vehículo al cliente
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <input
                  type="text"
                  placeholder="Nombre (Ej. Jetta Blanco, Moto...)"
                  value={newPlate}
                  onChange={(e) => setNewPlate(e.target.value.toUpperCase())}
                  disabled={actionLoading || offlineLocked}
                  style={{ flex: 1, textTransform: 'uppercase', marginBottom: 0 }}
                />
                <button
                  type="submit"
                  className="btn-primary"
                  style={{ width: 'auto', padding: '10px 18px', marginBottom: 0 }}
                  disabled={actionLoading || offlineLocked || !newPlate.trim()}
                >
                  Agregar
                </button>
              </div>
            </form>
          </div>
        )}
      </div>

      {/* Sección Recordatorios SMS e Instagram */}
      <div className="card">
        <div className="label">
          <span>📲</span> Recordatorios SMS e Instagram
        </div>
        <p className="sub" style={{ marginBottom: 14 }}>
          Envía recordatorios por segmento (cooldown de 10 días y enlace a Instagram) mediante Infobip.
        </p>

        <button
          type="button"
          className="btn-ghost"
          onClick={consultarElegibles}
          disabled={reminderLoading || offlineLocked}
        >
          {reminderLoading ? 'Consultando...' : 'Consultar clientes elegibles (sin costo)'}
        </button>

        {reminderStats && (
          <div
            style={{
              background: 'rgba(3, 7, 10, 0.75)',
              border: '1px solid var(--line)',
              borderRadius: '14px',
              padding: '12px 14px',
              marginBottom: '12px',
              fontSize: '13px',
            }}
          >
            <div style={{ fontWeight: 800, color: 'var(--aqua-neon)', marginBottom: 8 }}>
              Clientes elegibles hoy: {reminderStats.totalEligible}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px 12px', color: 'var(--text-dim)' }}>
              <span>Premio listo: <strong style={{ color: 'var(--gold-light)' }}>{reminderStats.bySegment?.PREMIO_LISTO ?? 0}</strong></span>
              <span>A 1 sello: <strong style={{ color: 'var(--aqua-soft)' }}>{reminderStats.bySegment?.A_UN_SELLO ?? 0}</strong></span>
              <span>Inactivo IG: <strong style={{ color: 'var(--aqua-soft)' }}>{reminderStats.bySegment?.INACTIVO_IG ?? 0}</strong></span>
              <span>Bienvenida IG: <strong style={{ color: 'var(--aqua-soft)' }}>{reminderStats.bySegment?.BIENVENIDA_IG ?? 0}</strong></span>
            </div>
          </div>
        )}

        <div className="row" style={{ marginTop: 4 }}>
          <button
            type="button"
            className="btn-ghost"
            onClick={enviarSmsPrueba}
            disabled={reminderLoading || offlineLocked}
            style={{ marginBottom: 0 }}
          >
            Enviarme SMS de prueba
          </button>
          <button
            type="button"
            className="btn-primary"
            onClick={() => setConfirmingCampaign(true)}
            disabled={reminderLoading || offlineLocked || confirmingCampaign}
            style={{ marginBottom: 0 }}
          >
            Enviar recordatorios ahora
          </button>
        </div>

        {confirmingCampaign && (
          <div className="reward-banner" style={{ marginTop: 12 }}>
            <strong>¿Confirmas enviar SMS reales a los clientes elegibles?</strong>
            <div className="row" style={{ marginTop: 10 }}>
              <button
                type="button"
                className="btn-gold"
                onClick={enviarCampanaRecordatorios}
                disabled={reminderLoading || offlineLocked}
                style={{ marginBottom: 0 }}
              >
                {reminderLoading ? 'Enviando...' : 'Sí, enviar ahora'}
              </button>
              <button
                type="button"
                className="btn-ghost"
                onClick={() => setConfirmingCampaign(false)}
                disabled={reminderLoading}
                style={{ marginBottom: 0 }}
              >
                Cancelar
              </button>
            </div>
          </div>
        )}

        {reminderToast && (
          <div className={`toast ${reminderToast.kind}`} style={{ marginTop: 12 }}>
            {reminderToast.msg}
          </div>
        )}
      </div>
    </div>
  );
}
