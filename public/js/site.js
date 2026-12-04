/* AsisteMuni · sitio público */
(() => {
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

  const FALLBACK_AREAS = [
    { nombre: 'Recursos Humanos', descripcion: 'Gestión del talento, bienestar del personal y coordinación del programa de prácticas.', color: '#0d5c4a', practicantes: 2 },
    { nombre: 'Tesorería y Finanzas', descripcion: 'Recaudación, pagos, control presupuestal y rendición de cuentas.', color: '#b7791f', practicantes: 2 },
    { nombre: 'Desarrollo Social', descripcion: 'Programas sociales, participación vecinal y atención a poblaciones vulnerables.', color: '#2f6fb3', practicantes: 2 },
    { nombre: 'Obras Públicas', descripcion: 'Proyectos de infraestructura, supervisión de obras y mantenimiento urbano.', color: '#9a4b2f', practicantes: 2 },
    { nombre: 'Asesoría Legal', descripcion: 'Contratos, normativa municipal, expedientes y defensa jurídica.', color: '#6b4fa3', practicantes: 1 },
    { nombre: 'Informática y Sistemas', descripcion: 'Soporte técnico, redes, sistemas municipales y transformación digital.', color: '#237a74', practicantes: 2 },
  ];

  const AREA_ICONS = {
    'Recursos Humanos': 'users',
    'Tesorería y Finanzas': 'chart',
    'Desarrollo Social': 'users',
    'Obras Públicas': 'building',
    'Asesoría Legal': 'book',
    'Informática y Sistemas': 'phone',
  };

  const state = { tz: 'America/Lima', offset: 0, clockTimer: null };

  function escapeHtml(value) {
    return String(value ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#39;');
  }

  function setText(selector, value) {
    $$(selector).forEach((node) => {
      node.textContent = value;
    });
  }

  function setStat(name, value) {
    $$(`[data-stat="${name}"]`).forEach((node) => {
      node.textContent = value;
    });
  }

  function formatNumber(value) {
    return new Intl.NumberFormat('es-PE').format(value);
  }

  function capitalize(text) {
    return text ? text.charAt(0).toUpperCase() + text.slice(1) : text;
  }

  function renderAreas(areas) {
    const grid = $('#areas-grid');
    if (!grid) return;
    if (!areas.length) {
      grid.innerHTML = '<div class="empty"><p>No hay áreas publicadas por el momento.</p></div>';
      return;
    }
    grid.innerHTML = areas
      .map((area) => {
        const icon = AREA_ICONS[area.nombre] || 'building';
        return `<article class="area-card reveal" style="--area-color:${escapeHtml(area.color || '#0d5c4a')}">
          <div class="area-top">
            <span class="area-icon"><svg class="icon" aria-hidden="true"><use href="#i-${icon}"/></svg></span>
            <span class="area-count">${Number(area.practicantes) || 0} practicante${Number(area.practicantes) === 1 ? '' : 's'}</span>
          </div>
          <h3>${escapeHtml(area.nombre)}</h3>
          <p>${escapeHtml(area.descripcion || 'Área de la municipalidad que recibe practicantes.')}</p>
        </article>`;
      })
      .join('');
    observeReveals();
  }

  function applyMuni(muni) {
    if (!muni) return;
    const logo = muni.muni_logo || '';
    document.body.style.setProperty(
      '--muni-background',
      muni.muni_fondo ? `url("${muni.muni_fondo}")` : 'none',
    );
    $$('[data-brand-image]').forEach((image) => {
      image.hidden = !logo;
      if (logo) image.src = logo;
      image.closest('.brand-mark')?.classList.toggle('has-custom', Boolean(logo));
    });
    $$('[data-brand-icon]').forEach((link) => {
      link.href = logo || '/icons/icon.svg';
      if (logo) link.removeAttribute('type');
      else link.type = 'image/svg+xml';
    });
    $$('[data-brand-apple]').forEach((link) => {
      link.href = logo.endsWith('.png') ? logo : '/icons/apple-touch-icon.png';
    });
    if (muni.muni_nombre) {
      setText('[data-muni-nombre]', muni.muni_nombre);
      document.title = `Programa de Prácticas · ${muni.muni_nombre}`;
    }
    if (muni.muni_direccion) setText('[data-muni-direccion]', muni.muni_direccion);
    if (muni.muni_horario) setText('[data-muni-horario]', muni.muni_horario);
    if (muni.muni_correo) {
      setText('[data-muni-correo]', muni.muni_correo);
      $$('[data-mailto]').forEach((link) => {
        const subject = String(link.getAttribute('href') || '').includes('?subject=')
          ? '?subject=Consulta%20sobre%20el%20programa%20de%20pr%C3%A1cticas'
          : '';
        link.setAttribute('href', `mailto:${muni.muni_correo}${subject}`);
      });
    }
    if (muni.muni_telefono) {
      setText('[data-muni-telefono]', muni.muni_telefono);
      const digits = String(muni.muni_telefono).replace(/[^\d+]/g, '');
      $$('[data-phone]').forEach((link) => link.setAttribute('href', `tel:${digits}`));
    }
  }

  function applyStats(stats) {
    if (!stats) return;
    if (stats.practicantes !== undefined) setStat('practicantes', formatNumber(stats.practicantes));
    if (stats.areas !== undefined) setStat('areas', formatNumber(stats.areas));
    if (stats.horasMes !== undefined) setStat('horasMes', formatNumber(Math.round(stats.horasMes)));
    if (stats.puntualidad !== undefined) setStat('puntualidad', Math.round(stats.puntualidad));
    if (stats.enOficina !== undefined) setStat('enOficina', formatNumber(stats.enOficina));
  }

  function startClock(ahora) {
    if (!ahora) return;
    state.tz = ahora.tz || state.tz;
    state.offset = Date.now() - Date.parse(ahora.iso);
    const timeFmt = new Intl.DateTimeFormat('es-PE', {
      timeZone: state.tz,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    const secFmt = new Intl.DateTimeFormat('es-PE', {
      timeZone: state.tz,
      second: '2-digit',
    });
    const dateFmt = new Intl.DateTimeFormat('es-PE', {
      timeZone: state.tz,
      weekday: 'long',
      day: 'numeric',
      month: 'long',
    });

    const tick = () => {
      const now = new Date(Date.now() - state.offset);
      const time = timeFmt.format(now);
      const seconds = secFmt.format(now);
      const clock = $('#hero-clock');
      const sec = $('#hero-seconds');
      const date = $('#hero-date');
      if (clock) clock.textContent = time;
      if (sec) sec.textContent = `:${seconds}`;
      if (date) date.textContent = capitalize(dateFmt.format(now));
    };

    tick();
    if (state.clockTimer) clearInterval(state.clockTimer);
    state.clockTimer = setInterval(tick, 1000);

    const weekdayMap = { Sun: 7, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
    const weekdayShort = new Intl.DateTimeFormat('en-US', {
      timeZone: state.tz,
      weekday: 'short',
    }).format(new Date());
    const day = weekdayMap[weekdayShort] || 1;
    const days = $$('.week-mini .day');
    days.forEach((node, index) => {
      node.classList.toggle('today', index + 1 === day);
    });
  }

  async function loadPublic() {
    try {
      const response = await fetch('/api/publico', { headers: { Accept: 'application/json' } });
      if (!response.ok) throw new Error('No se pudo cargar la información');
      const data = await response.json();
      applyMuni(data.muni);
      applyStats(data.stats);
      renderAreas(data.areas && data.areas.length ? data.areas : FALLBACK_AREAS);
      startClock(data.ahora);
    } catch {
      renderAreas(FALLBACK_AREAS);
      startClock({
        iso: new Date().toISOString(),
        tz: 'America/Lima',
      });
    }
  }

  let revealObserver = null;
  function observeReveals() {
    const nodes = $$('.reveal:not(.in)');
    if (!('IntersectionObserver' in window)) {
      nodes.forEach((node) => node.classList.add('in'));
      return;
    }
    if (!revealObserver) {
      revealObserver = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting) {
              entry.target.classList.add('in');
              revealObserver.unobserve(entry.target);
            }
          }
        },
        { threshold: 0.12, rootMargin: '0px 0px -40px 0px' },
      );
    }
    nodes.forEach((node) => revealObserver.observe(node));
  }

  function setupNav() {
    const toggle = $('#nav-toggle');
    const nav = $('#site-nav');
    const icon = $('#nav-icon');
    const header = $('#site-header');
    if (!toggle || !nav) return;

    const close = () => {
      nav.classList.remove('open');
      toggle.setAttribute('aria-expanded', 'false');
      toggle.setAttribute('aria-label', 'Abrir menú');
      if (icon) icon.querySelector('use')?.setAttribute('href', '#i-menu');
    };

    toggle.addEventListener('click', () => {
      const open = !nav.classList.contains('open');
      nav.classList.toggle('open', open);
      toggle.setAttribute('aria-expanded', String(open));
      toggle.setAttribute('aria-label', open ? 'Cerrar menú' : 'Abrir menú');
      if (icon) icon.querySelector('use')?.setAttribute('href', open ? '#i-close' : '#i-menu');
    });

    nav.querySelectorAll('a').forEach((link) => link.addEventListener('click', close));
    window.addEventListener('resize', () => {
      if (window.innerWidth > 900) close();
    });

    const onScroll = () => {
      if (header) header.classList.toggle('scrolled', window.scrollY > 8);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
  }

  function setupFooter() {
    const year = new Date().getFullYear();
    const node = $('#year');
    if (node) node.textContent = String(year);
    const heroYear = $('#hero-year');
    if (heroYear) heroYear.textContent = String(year);
  }

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    if (!/^https?:$/.test(location.protocol)) return;
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }

  document.addEventListener('DOMContentLoaded', () => {
    setupNav();
    setupFooter();
    observeReveals();
    loadPublic();
    registerServiceWorker();
  });
})();
