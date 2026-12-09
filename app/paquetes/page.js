'use client';

import { useState, useEffect, useRef } from 'react';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  ArrowsLeftRight,
  Car,
  Check,
  Crown,
  Drop,
  GearSix,
  HouseLine,
  InstagramLogo,
  MapPin,
  Phone,
  SealCheck,
  Sparkle,
  WhatsappLogo,
} from '@phosphor-icons/react';

const washPackages = [
  {
    name: 'Express',
    price: '$300',
    summary: 'El cuidado esencial para que tu auto vuelva a verse impecable.',
    sections: [
      {
        title: 'Exterior',
        Icon: Car,
        items: [
          { bold: 'Llantas, rines y tolvas', rest: 'tallados a fondo' },
          { bold: 'Prelavado sin contacto', rest: '+ espuma activa a mano (sin rayones)' },
          { bold: 'Cristales exteriores', rest: 'y marcos de puertas limpios' },
          { bold: 'Secado sin rayar', rest: 'con acabado brillante en carrocería' },
        ],
      },
      {
        title: 'Interior',
        Icon: Sparkle,
        items: [
          { bold: 'Aspirado completo', rest: 'en tapetes de tela, asientos y tapicería' },
          { bold: 'Tallado de plásticos', rest: '(tablero, puertas, tapetes) y cristales' },
          { bold: 'Aroma a escoger', rest: '(pregunta por nuestras opciones)' },
        ],
      },
    ],
    href: `https://wa.me/524421549668?text=${encodeURIComponent(
      '¡Hola! Quiero agendar el paquete Express ($300) a domicilio.'
    )}`,
  },
  {
    name: 'Premium',
    price: '$550',
    summary: 'Protección y detalle profundo para una presencia que se nota.',
    sections: [
      {
        title: 'Exterior',
        Icon: Car,
        items: [
          { bold: 'Todo Car Wash Express', rest: 'incluido' },
          { bold: 'Eliminación de insectos', rest: 'y limpieza total de marcos y cajuela' },
          { bold: 'Abrillantado de plásticos', rest: 'y aplicación de cera rápida' },
        ],
      },
      {
        title: 'Interior',
        Icon: Sparkle,
        items: [
          { bold: 'Todo Car Wash Express', rest: 'incluido' },
          { bold: 'Desinfección de tapetes', rest: '+ limpieza profunda de plásticos' },
          { bold: 'Hidratación para piel', rest: 'y aroma a escoger' },
        ],
      },
    ],
    href: `https://wa.me/524421549668?text=${encodeURIComponent(
      '¡Hola! Quiero agendar el paquete Premium ($550) a domicilio.'
    )}`,
    featured: true,
  },
  {
    name: 'Premium Plus',
    price: '$950',
    summary: 'El servicio completo, incluido el detallado de motor.',
    sections: [
      {
        title: 'Paquetes incluidos',
        Icon: SealCheck,
        items: [
          { bold: 'Express + Premium', rest: 'completos en exterior e interior' },
        ],
      },
      {
        title: 'Lavado de motor',
        Icon: GearSix,
        items: [
          { bold: 'Desengrasante en cofre', rest: '(incluyendo interior) sin aceite ni grasa' },
          { bold: 'Lavado, secado y brillo', rest: 'en plásticos del motor' },
        ],
      },
    ],
    href: `https://wa.me/524421549668?text=${encodeURIComponent(
      '¡Hola! Quiero agendar el paquete Premium Plus ($950) con motor a domicilio.'
    )}`,
    premium: true,
  },
];

const engineTiers = [
  { label: 'Auto chico', price: '$300' },
  { label: 'Camioneta / Suburban', price: '$350' },
  { label: 'Muy sucio', price: '$500' },
];

const extraServices = [
  {
    name: 'Descontaminación de cristales',
    detail: 'Elimina sarro, gotas de agua dura y marcas de lluvia ácida.',
    tag: 'Cristales',
    href: `https://wa.me/524421549668?text=${encodeURIComponent(
      '¡Hola! Quiero cotizar el servicio de Descontaminación de cristales.'
    )}`,
  },
  {
    name: 'Hidratación de asientos de piel',
    detail: 'Limpieza profunda y nutrición Vonixx con acabado natural, sin grasa.',
    tag: 'Piel Vonixx',
    href: `https://wa.me/524421549668?text=${encodeURIComponent(
      '¡Hola! Quiero cotizar el servicio de Hidratación de asientos de piel con Vonixx.'
    )}`,
  },
];

function ServiceList({ title, items, Icon }) {
  return (
    <section className="package-detail">
      <h3>
        <Icon size={18} weight="bold" /> {title}
      </h3>
      <ul>
        {items.map((item) => (
          <li key={item.bold}>
            <Check size={16} weight="bold" />
            <span>
              <strong>{item.bold}</strong> {item.rest}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function PaquetesPage() {
  const router = useRouter();
  const pageRef = useRef(null);

  const [activeNav, setActiveNav] = useState('sec-lavados');
  const [sliderPos, setSliderPos] = useState(50);
  const [isQuickSnap, setIsQuickSnap] = useState(false);
  const motorInteractedRef = useRef(false);
  const motorTimersRef = useRef([]);

  function clearMotorDemoTimers() {
    motorTimersRef.current.forEach((id) => clearTimeout(id));
    motorTimersRef.current = [];
  }

  function handleSliderDrag(e) {
    motorInteractedRef.current = true;
    clearMotorDemoTimers();
    setIsQuickSnap(false);
    setSliderPos(Number(e.target.value));
  }

  function handleQuickSnap(targetPos) {
    motorInteractedRef.current = true;
    clearMotorDemoTimers();
    setIsQuickSnap(true);
    setSliderPos(targetPos);
  }

  useEffect(() => {
    const root = pageRef.current;
    if (!root) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const revealEls = root.querySelectorAll('.reveal-card');
    const revealObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            revealObserver.unobserve(entry.target);

            if (
              entry.target.id === 'sec-motor' &&
              !prefersReduced &&
              !motorInteractedRef.current
            ) {
              clearMotorDemoTimers();
              const t1 = setTimeout(() => {
                if (!motorInteractedRef.current) {
                  setIsQuickSnap(true);
                  setSliderPos(76);
                }
              }, 260);
              const t2 = setTimeout(() => {
                if (!motorInteractedRef.current) {
                  setIsQuickSnap(true);
                  setSliderPos(24);
                }
              }, 720);
              const t3 = setTimeout(() => {
                if (!motorInteractedRef.current) {
                  setIsQuickSnap(true);
                  setSliderPos(50);
                }
              }, 1180);
              motorTimersRef.current = [t1, t2, t3];
            }
          }
        });
      },
      { threshold: 0.06, rootMargin: '0px 0px -24px 0px' }
    );
    revealEls.forEach((el) => revealObserver.observe(el));

    const sectionIds = ['sec-lavados', 'sec-vestiduras', 'sec-motor', 'sec-extras'];
    const sectionObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            setActiveNav(entry.target.id);
          }
        });
      },
      { rootMargin: '-22% 0px -58% 0px', threshold: 0.05 }
    );
    sectionIds.forEach((id) => {
      const el = document.getElementById(id);
      if (el) sectionObserver.observe(el);
    });

    return () => {
      clearMotorDemoTimers();
      revealObserver.disconnect();
      sectionObserver.disconnect();
    };
  }, []);

  const upholsteryHref = `https://wa.me/524421549668?text=${encodeURIComponent(
    '¡Hola! Quiero solicitar información para agendar el Lavado de vestiduras.'
  )}`;
  const engineHref = `https://wa.me/524421549668?text=${encodeURIComponent(
    '¡Hola! Quiero solicitar información para agendar el Lavado de motor con vapor.'
  )}`;

  return (
    <>
      <div className="bubbles-container" aria-hidden="true">
        <div className="bubble" />
        <div className="bubble" />
        <div className="bubble" />
        <div className="bubble" />
        <div className="bubble" />
      </div>
      <main ref={pageRef} className="catalog-page">
      <header className="catalog-hero">
        <div className="hero-top-row">
          <div className="catalog-brand">
            <Drop size={18} weight="fill" /> La Carpita
          </div>
          <button
            type="button"
            onClick={() => router.push('/')}
            className="catalog-secondary hero-stamps-pill"
          >
            <SealCheck size={16} weight="fill" className="stamps-icon" />
            <span>Mis sellos</span>
            <ArrowRight size={13} weight="bold" className="stamps-arrow" />
          </button>
        </div>
        <div className="catalog-hero-copy">
          <h1>
            <span>+1 sello gratis</span>
            <strong>al seguirnos.</strong>
          </h1>
          <span className="hero-ig-note">Síguenos y muéstralo al lavador.</span>
          <div className="catalog-actions">
            <a
              href="https://www.instagram.com/car_wash_la_carpita"
              target="_blank"
              rel="noopener noreferrer"
              className="catalog-primary hero-ig-btn"
            >
              <InstagramLogo size={20} weight="fill" /> Seguir en Instagram
            </a>
          </div>
        </div>
        <div className="catalog-hero-image">
          <Image
            src="/images/acabado.jpg"
            alt="Camioneta con acabado brillante después del servicio"
            fill
            priority
            sizes="(max-width: 680px) 100vw, 680px"
          />
        </div>
      </header>

      <section className="catalog-intro">
        <p>La Carpita a domicilio</p>
        <h2>Ve nuestros servicios.</h2>
      </section>

      <nav className="sticky-jump-wrap" aria-label="Accesos rápidos">
        <div className="quick-jump-bar">
          <a href="#sec-lavados" className={activeNav === 'sec-lavados' ? 'is-active' : ''}>
            Lavados
          </a>
          <a href="#sec-vestiduras" className={activeNav === 'sec-vestiduras' ? 'is-active' : ''}>
            Vestiduras
          </a>
          <a href="#sec-motor" className={activeNav === 'sec-motor' ? 'is-active' : ''}>
            Motor
          </a>
          <a href="#sec-extras" className={activeNav === 'sec-extras' ? 'is-active' : ''}>
            Extras
          </a>
        </div>
      </nav>

      <section className="package-menu" aria-label="Catálogo de servicios">
        <div id="sec-lavados" className="package-group">
          {washPackages.map((service) => (
            <article
              key={service.name}
              className={`service-sheet reveal-card ${service.featured ? 'is-featured' : ''} ${
                service.premium ? 'is-premium' : ''
              }`}
            >
              <div className="service-sheet-top">
                <div>
                  {service.featured && (
                    <span className="service-mark">
                      <Sparkle size={14} weight="fill" /> Recomendado
                    </span>
                  )}
                  {service.premium && (
                    <span className="service-mark">
                      <Crown size={14} weight="fill" /> Servicio completo
                    </span>
                  )}
                  <h2>{service.name}</h2>
                  <p>{service.summary}</p>
                </div>
                <strong>{service.price}</strong>
              </div>
              <div className="service-columns">
                {service.sections.map((section) => (
                  <ServiceList
                    key={section.title}
                    title={section.title}
                    items={section.items}
                    Icon={section.Icon}
                  />
                ))}
              </div>
              <a
                href={service.href}
                target="_blank"
                rel="noopener noreferrer"
                className="service-cta"
              >
                Solicitar {service.name} <ArrowRight size={18} weight="bold" />
              </a>
            </article>
          ))}
        </div>

        {/* LAVADO DE VESTIDURAS */}
        <article id="sec-vestiduras" className="service-sheet is-featured reveal-card">
          <div className="service-sheet-top">
            <div>
              <span className="service-mark">
                <Sparkle size={14} weight="fill" /> Inyección-succión
              </span>
              <h2>Lavado de vestiduras</h2>
              <p>Limpieza profunda interior + lavado básico exterior incluido.</p>
            </div>
            <div className="price-stack">
              <strong>$1,500</strong>
              <span>Desde · en local</span>
            </div>
          </div>

          <div className="price-info-grid price-info-two" aria-label="Tarifas de lavado de vestiduras">
            <div className="price-info-item">
              <span>
                <MapPin size={14} weight="bold" /> En local
              </span>
              <strong>$1,500</strong>
            </div>
            <div className="price-info-item">
              <span>
                <HouseLine size={14} weight="bold" /> A domicilio
              </span>
              <strong>$1,700</strong>
            </div>
          </div>

          <div className="spec-chips-row">
            <span>
              <Drop size={13} weight="fill" /> Inyección-succión
            </span>
            <span>
              <Car size={13} weight="bold" /> Desmontaje trasero
            </span>
            <span>
              <Sparkle size={13} weight="fill" /> Exterior incluido
            </span>
          </div>

          <div className="service-media-box">
            <video
              src="/images/video-aspiradora.mp4"
              autoPlay
              muted
              loop
              playsInline
              preload="metadata"
            />
            <span className="live-pill">
              <i /> Extracción en vivo
            </span>
          </div>

          <div className="service-columns">
            <section className="package-detail">
              <h3>
                <Sparkle size={18} weight="bold" /> Qué incluye
              </h3>
              <ul>
                <li>
                  <Check size={16} weight="bold" />
                  <span>
                    Limpieza profunda con <strong>máquina de inyección-succión</strong> en asientos,
                    alfombra y cielo
                  </span>
                </li>
                <li>
                  <Check size={16} weight="bold" />
                  <span>
                    <strong>Desmontaje de asientos traseros</strong> para limpieza a detalle de
                    cajuela
                  </span>
                </li>
                <li>
                  <Check size={16} weight="bold" />
                  <span>
                    Limpieza, protección e <strong>hidratación de plásticos</strong> interiores
                  </span>
                </li>
                <li>
                  <Check size={16} weight="bold" />
                  <span>
                    Incluye <strong>lavado básico exterior</strong>
                  </span>
                </li>
              </ul>
            </section>
          </div>

          <a
            href={upholsteryHref}
            target="_blank"
            rel="noopener noreferrer"
            className="service-cta"
          >
            Solicitar lavado de vestiduras <ArrowRight size={18} weight="bold" />
          </a>
        </article>

        {/* LAVADO DE MOTOR */}
        <article id="sec-motor" className="service-sheet is-premium reveal-card">
          <div className="service-sheet-top">
            <div>
              <span className="service-mark">
                <GearSix size={14} weight="fill" /> Vapor seguro · Vonixx
              </span>
              <h2>Lavado de motor</h2>
              <p>Limpieza con vapor protegiendo cables sueltos para cero cortos.</p>
            </div>
            <div className="price-stack">
              <strong>$300</strong>
              <span>Desde · auto chico</span>
            </div>
          </div>

          <div className="price-info-grid price-info-three" aria-label="Tarifas de lavado de motor">
            {engineTiers.map((tier) => (
              <div key={tier.label} className="price-info-item is-gold">
                <span>{tier.label}</span>
                <strong>{tier.price}</strong>
              </div>
            ))}
          </div>

          {/* Comparador Antes / Después */}
          <div className="ba-slider-box" aria-label="Comparador antes y después de lavado de motor">
            <img
              src="/images/motor-limpio.jpeg"
              alt="Motor detallado con vapor y productos Vonixx"
              className="ba-img ba-img-after"
            />
            <div
              className={`ba-before-clip ${isQuickSnap ? 'is-snapping' : ''}`}
              style={{ clipPath: `inset(0 ${100 - sliderPos}% 0 0)` }}
            >
              <img
                src="/images/motor-sucio.jpeg"
                alt="Motor sucio antes del servicio"
                className="ba-img ba-img-before"
              />
            </div>

            <span className="ba-corner-tag ba-tag-before">Antes</span>
            <span className="ba-corner-tag ba-tag-after">Después</span>

            <input
              type="range"
              min="0"
              max="100"
              value={sliderPos}
              onChange={handleSliderDrag}
              className="ba-range-input"
              aria-label="Desliza para comparar antes y después"
            />

            <div
              className={`ba-divider ${isQuickSnap ? 'is-snapping' : ''}`}
              style={{ left: `${sliderPos}%` }}
            >
              <span className="ba-knob">
                <ArrowsLeftRight size={16} weight="bold" />
              </span>
            </div>

            <div className="ba-quick-bar">
              <button
                type="button"
                className={sliderPos === 100 ? 'is-active' : ''}
                onClick={() => handleQuickSnap(100)}
              >
                Antes
              </button>
              <button
                type="button"
                className={sliderPos === 50 ? 'is-active' : ''}
                onClick={() => handleQuickSnap(50)}
              >
                50 / 50
              </button>
              <button
                type="button"
                className={sliderPos === 0 ? 'is-active' : ''}
                onClick={() => handleQuickSnap(0)}
              >
                Después
              </button>
            </div>
          </div>

          <div className="service-columns">
            <section className="package-detail">
              <h3>
                <GearSix size={18} weight="bold" /> Proceso y detalle
              </h3>
              <ul>
                <li>
                  <Check size={16} weight="bold" />
                  <span>
                    Limpieza con <strong>máquina de vapor</strong> protegiendo cables sueltos para
                    no generar corto
                  </span>
                </li>
                <li>
                  <Check size={16} weight="bold" />
                  <span>
                    Detallado fino con brochas y productos <strong>Vonixx</strong> en mangueras y
                    plásticos
                  </span>
                </li>
                <li>
                  <Check size={16} weight="bold" />
                  <span>
                    Acabado <strong>brilloso (con dressing)</strong> o{' '}
                    <strong>natural (sin dressing)</strong> a elección del cliente
                  </span>
                </li>
              </ul>
            </section>
          </div>

          <a
            href={engineHref}
            target="_blank"
            rel="noopener noreferrer"
            className="service-cta"
          >
            Solicitar lavado de motor <ArrowRight size={18} weight="bold" />
          </a>
        </article>

        {/* SERVICIOS EXTRA */}
        <article id="sec-extras" className="service-sheet extras-sheet reveal-card">
          <div className="service-sheet-top">
            <div>
              <span className="service-mark">
                <Sparkle size={14} weight="fill" /> Complementos
              </span>
              <h2>Servicios extra</h2>
              <p>Agrégalos a tu lavado o pídelos por separado.</p>
            </div>
            <strong>Cotízalo</strong>
          </div>

          <div className="extras-list">
            {extraServices.map((extra) => (
              <div key={extra.name} className="extra-row">
                <div>
                  <span className="extra-mini-tag">{extra.tag}</span>
                  <h3>{extra.name}</h3>
                  <p>{extra.detail}</p>
                </div>
                <a
                  href={extra.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="extra-quote-btn"
                >
                  Cotizar <ArrowRight size={15} weight="bold" />
                </a>
              </div>
            ))}
          </div>
        </article>
      </section>

      <section className="image-story reveal-card">
        <div className="image-story-copy">
          <p>Insumos Vonixx</p>
          <h2>Química profesional en cada auto.</h2>
          <span>
            Trabajamos con la línea profesional <strong>Vonixx</strong> para limpiar a profundidad,
            hidratar piel y plásticos, y cuidar cada superficie sin maltratar.
          </span>
          <div className="vonixx-pills">
            <span>Sintra</span>
            <span>Restaurax</span>
            <span>Glazy</span>
            <span>Blend</span>
          </div>
        </div>
        <figure className="image-story-main">
          <video
            src="/images/video-productos.mp4"
            autoPlay
            muted
            loop
            playsInline
            preload="metadata"
          />
          <span className="live-pill">
            <i /> Productos Vonixx
          </span>
        </figure>
      </section>

      <footer className="catalog-footer">
        <h2>¿Listo para agendar?</h2>
        <p>Escríbenos o llámanos. Vamos hasta donde esté tu auto.</p>
        <div className="contact-grid">
          <a href="https://wa.me/524421549668" target="_blank" rel="noopener noreferrer">
            <WhatsappLogo size={20} weight="fill" />
            <span>
              WhatsApp
              <br />
              <strong>442 154 9668</strong>
            </span>
          </a>
          <a href="https://wa.me/524427190950" target="_blank" rel="noopener noreferrer">
            <WhatsappLogo size={20} weight="fill" />
            <span>
              WhatsApp
              <br />
              <strong>442 719 0950</strong>
            </span>
          </a>
          <a
            href="https://www.instagram.com/car_wash_la_carpita"
            target="_blank"
            rel="noopener noreferrer"
          >
            <InstagramLogo size={20} weight="fill" />
            <span>
              Instagram
              <br />
              <strong>@car_wash_la_carpita</strong>
            </span>
          </a>
          <a href="tel:4421549668">
            <Phone size={20} weight="fill" />
            <span>
              Llamar
              <br />
              <strong>442 154 9668</strong>
            </span>
          </a>
        </div>
      </footer>
    </main>
    </>
  );
}
