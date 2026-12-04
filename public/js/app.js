/* AsisteMuni · arranque, sesión, navegación y armazón de la aplicación */

import {
  api,
  state,
  setSession,
  updateClockOffset,
  escapeHtml,
  icon,
  avatar,
  personName,
  fmtDateLong,
  ROLE_LABEL,
  toast,
  confirmDialog,
  setButtonLoading,
  isStandalone,
  isNativeAndroidApp,
  registerServiceWorker,
  emptyState,
} from './lib.js';
import './theme.js';
import { renderLogin } from './views/auth.js';
import { renderDashboard } from './views/dashboard.js';
import { renderAsistencia } from './views/attendance.js';
import { renderPracticantes } from './views/practitioners.js';
import { renderSupervisores } from './views/supervisors.js';
import { renderJustificaciones } from './views/justifications.js';
import { renderReportes } from './views/reports.js';
import { renderConfiguracion } from './views/settings.js';
import { renderPerfil } from './views/profile.js';

const app = document.getElementById('app');

const ALL_ROLES = ['admin', 'supervisor', 'practicante'];
const MANAGERS = ['admin', 'supervisor'];

const ROUTES = {
  panel: {
    label: 'Panel',
    crumb: 'Inicio',
    icon: 'grid',
    view: renderDashboard,
    roles: ALL_ROLES,
  },
  asistencia: {
    label: 'Asistencia',
    crumb: 'Control de asistencia',
    icon: 'clipboard',
    view: renderAsistencia,
    roles: ALL_ROLES,
  },
  practicantes: {
    label: 'Practicantes',
    crumb: 'Gestión de personas',
    icon: 'users',
    view: renderPracticantes,
    roles: MANAGERS,
  },
  supervisores: {
    label: 'Supervisores',
    crumb: 'Gestión de supervisores',
    icon: 'shield',
    view: renderSupervisores,
    roles: ['admin'],
  },
  justificaciones: {
    label: 'Justificaciones',
    crumb: 'Revisión de casos',
    icon: 'file-check',
    view: renderJustificaciones,
    roles: ALL_ROLES,
  },
  reportes: {
    label: 'Reportes',
    crumb: 'Analítica de asistencia',
    icon: 'chart',
    view: renderReportes,
    roles: MANAGERS,
  },
  configuracion: {
    label: 'Configuración',
    crumb: 'Administración del sistema',
    icon: 'settings',
    view: renderConfiguracion,
    roles: ['admin'],
  },
  perfil: {
    label: 'Mi perfil',
    crumb: 'Cuenta personal',
    icon: 'user',
    view: renderPerfil,
    roles: ALL_ROLES,
  },
};

const BOTTOM_NAV = {
  admin: ['panel', 'asistencia', 'practicantes', 'justificaciones', 'perfil'],
  supervisor: ['panel', 'asistencia', 'practicantes', 'justificaciones', 'perfil'],
  practicante: ['panel', 'asistencia', 'justificaciones', 'perfil'],
};

let viewRoot = null;
let currentCleanup = null;
let currentRoute = '';
let navToken = 0;
let booted = false;

/* ------------------------------------------------------------------ marca */

function brandMark(size = 38) {
  return `<span class="brand-mark" style="width:${size}px;height:${size}px">
    <svg viewBox="0 0 64 64" aria-hidden="true">
      <circle cx="32" cy="17" r="6" fill="#d9a521"/>
      <path d="M32 24 48 33H16Z" fill="#f7f5ef"/>
      <rect x="19" y="36" width="5.5" height="14" rx="1" fill="#f7f5ef"/>
      <rect x="29.25" y="36" width="5.5" height="14" rx="1" fill="#f7f5ef"/>
      <rect x="39.5" y="36" width="5.5" height="14" rx="1" fill="#f7f5ef"/>
      <rect x="16" y="52" width="32" height="4" rx="2" fill="#f7f5ef"/>
    </svg>
    <img class="brand-image" data-brand-image alt="" hidden>
  </span>`;
}

function muniName() {
  return state.muni?.muni_nombre || 'Municipalidad Distrital de Santa Rosa';
}

function routeLabel(route) {
  const meta = ROUTES[route] || ROUTES.panel;
  if (state.user?.rol !== 'practicante') return meta.label;
  if (route === 'asistencia') return 'Mi asistencia';
  if (route === 'justificaciones') return 'Mis justificaciones';
  if (route === 'panel') return 'Mi jornada';
  return meta.label;
}

/* ------------------------------------------------------------------ navegación */

function parseHash() {
  const hash = location.hash.replace(/^#\/?/, '').split('?')[0].trim();
  return hash || 'panel';
}

function canAccess(route) {
  const meta = ROUTES[route];
  if (!meta) return false;
  return meta.roles.includes(state.user?.rol);
}

function navigate(hash) {
  const target = hash.startsWith('#') ? hash : `#/${hash}`;
  if (location.hash === target) {
    handleRoute();
  } else {
    location.hash = target;
  }
}

async function handleRoute() {
  if (!state.user) return;
  let route = parseHash();
  if (!canAccess(route)) {
    route = 'panel';
    if (location.hash !== '#/panel') history.replaceState(null, '', '#/panel');
  }

  const token = (navToken += 1);
  if (typeof currentCleanup === 'function') {
    try {
      currentCleanup();
    } catch {
      /* noop */
    }
  }
  currentCleanup = null;
  currentRoute = route;

  closeSidebar();
  closeUserMenu();
  updateChrome();

  if (!viewRoot || !viewRoot.isConnected) {
    viewRoot = app.querySelector('#view');
  }
  if (!viewRoot) return;

  const fresh = document.createElement('main');
  fresh.className = 'view';
  fresh.id = 'view';
  viewRoot.replaceWith(fresh);
  viewRoot = fresh;
  fresh.innerHTML = `<div class="loading-view" style="padding:4px 0">
    <div class="skeleton" style="height:42px;width:260px"></div>
    <div class="loading-kpis">
      <div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div>
    </div>
    <div class="skeleton loading-block"></div>
  </div>`;
  window.scrollTo({ top: 0, behavior: 'auto' });

  const ctx = {
    navigate,
    reload: () => handleRoute(),
    logout: () => logout(),
    refreshPending,
    refreshChrome: () => {
      updateChrome();
      updateBranding();
      updateInstallUI();
    },
    onLogin,
  };

  try {
    const cleanup = await ROUTES[route].view(fresh, ctx);
    if (token !== navToken) return;
    if (typeof cleanup === 'function') currentCleanup = cleanup;
  } catch (error) {
    if (token !== navToken) return;
    console.error(error);
    const status = error?.status;
    fresh.innerHTML = emptyState(
      status === 403 ? 'shield' : 'alert',
      status === 403 ? 'No tienes permiso para esta sección' : 'No se pudo cargar la información',
      error?.message || 'Inténtalo nuevamente en unos segundos.',
      '<button class="btn btn-primary btn-sm" type="button" data-retry>Reintentar</button>',
    );
    fresh.querySelector('[data-retry]')?.addEventListener('click', () => handleRoute());
  }
}

function updateChrome() {
  const meta = ROUTES[currentRoute] || ROUTES.panel;
  const crumb = document.querySelector('[data-topbar-crumb]');
  const title = document.querySelector('[data-topbar-title]');
  if (crumb) crumb.textContent = meta.crumb;
  if (title) title.textContent = routeLabel(currentRoute);
  document.querySelectorAll('[data-nav]').forEach((link) => {
    link.classList.toggle('active', link.dataset.nav === currentRoute);
  });
  if (state.user) {
    document.title = `${routeLabel(currentRoute)} · ${muniName()}`;
  }
}

function updateBranding() {
  document.querySelectorAll('[data-muni-name]').forEach((node) => {
    node.textContent = muniName();
  });
  document.querySelectorAll('[data-muni-siglas]').forEach((node) => {
    node.textContent = state.muni?.muni_siglas || 'MUNI';
  });
  const logo = state.muni?.muni_logo || '';
  document.querySelectorAll('[data-brand-image]').forEach((image) => {
    image.hidden = !logo;
    if (logo) image.src = logo;
    image.closest('.brand-mark')?.classList.toggle('has-custom', Boolean(logo));
  });
  document.body.style.setProperty(
    '--muni-background',
    state.muni?.muni_fondo ? `url("${state.muni.muni_fondo}")` : 'none',
  );
  document.querySelectorAll('[data-brand-icon]').forEach((link) => {
    if (logo) {
      link.href = logo;
      link.removeAttribute('type');
    } else {
      link.href = '/icons/icon.svg';
      link.type = 'image/svg+xml';
    }
  });
  document.querySelectorAll('[data-brand-apple]').forEach((link) => {
    link.href = logo?.endsWith('.png') ? logo : '/icons/apple-touch-icon.png';
  });
  if (state.user) document.title = `${routeLabel(currentRoute)} · ${muniName()}`;
}

/* ------------------------------------------------------------------ pendientes */

async function refreshPending() {
  if (!state.user) return;
  if (state.user.rol === 'practicante') {
    state.pendingCount = 0;
    updatePendingBadges();
    return;
  }
  try {
    const data = await api('/api/justificaciones?estado=pendiente', { quiet: true });
    state.pendingCount = Number(data.pendientes ?? data.rows?.length ?? 0);
  } catch {
    /* silencioso: el contador no debe romper la vista */
  }
  updatePendingBadges();
}

function updatePendingBadges() {
  const count = Number(state.pendingCount) || 0;
  document.querySelectorAll('[data-pending-badge]').forEach((node) => {
    node.textContent = count > 99 ? '99+' : String(count);
    node.hidden = count <= 0;
  });
}

/* ------------------------------------------------------------------ armazón */

function navSections() {
  if (state.user?.rol === 'practicante') {
    return [
      {
        label: 'Mi jornada',
        items: ['panel', 'asistencia', 'justificaciones'],
      },
      { label: 'Cuenta', items: ['perfil'] },
    ];
  }
  return [
    { label: 'Principal', items: ['panel'] },
    {
      label: 'Gestión',
      items:
        state.user?.rol === 'admin'
          ? ['asistencia', 'practicantes', 'supervisores']
          : ['asistencia', 'practicantes'],
    },
    { label: 'Revisión', items: ['justificaciones'] },
    { label: 'Análisis', items: ['reportes'] },
    {
      label: 'Sistema',
      items: state.user?.rol === 'admin' ? ['configuracion', 'perfil'] : ['perfil'],
    },
  ];
}

function navLink(route, { mobile = false } = {}) {
  const meta = ROUTES[route];
  const pendingBadge =
    route === 'justificaciones' && state.user?.rol !== 'practicante'
      ? '<span class="nav-badge" data-pending-badge hidden>0</span>'
      : '';
  return `<a class="${mobile ? '' : 'nav-link'} ${
    route === currentRoute ? 'active' : ''
  }" href="#/${route}" data-nav="${route}">
    ${icon(meta.icon)}
    <span>${escapeHtml(routeLabel(route))}</span>
    ${pendingBadge}
  </a>`;
}

function renderShell() {
  const user = state.user;
  const mobileItems = BOTTOM_NAV[user.rol] || BOTTOM_NAV.practicante;
  const sections = navSections()
    .map(
      (section) => `<div class="nav-label">${escapeHtml(section.label)}</div>
        ${section.items.map((route) => navLink(route)).join('')}`,
    )
    .join('');

  app.innerHTML = `<div class="app-shell" id="app-shell">
    <div class="sidebar-overlay" id="sidebar-overlay"></div>
    <aside class="sidebar" id="sidebar" aria-label="Navegación principal">
      <a class="brand" href="#/panel" aria-label="Ir al panel">
        ${brandMark()}
        <span class="brand-text">
          <strong data-muni-name>${escapeHtml(muniName())}</strong>
          <small>Asistencia de practicantes</small>
        </span>
      </a>

      <div class="sidebar-scroll">${sections}</div>

      <div class="sidebar-foot">
        <div class="sidebar-user">
          ${avatar(user)}
          <span class="user-text">
            <strong>${escapeHtml(personName(user))}</strong>
            <small>${escapeHtml(ROLE_LABEL[user.rol] || user.rol)}</small>
          </span>
        </div>
        ${isNativeAndroidApp() ? '' : `<a class="sidebar-action" href="/" target="_blank" rel="noopener">${icon(
          'external',
        )} <span>Sitio público</span></a>`}
        <button class="sidebar-action sidebar-logout" type="button" id="sidebar-logout">
          ${icon('logout')} <span>Cerrar sesión</span>
        </button>
        ${isNativeAndroidApp() ? '' : `<button class="sidebar-install" type="button" id="sidebar-install" hidden>
          ${icon('download')} <span>Instalar aplicación</span>
        </button>`}
      </div>
    </aside>

    <div class="app-main">
      <header class="topbar">
        <button class="mobile-menu-btn" type="button" id="mobile-menu" aria-label="Abrir menú" aria-controls="sidebar">
          ${icon('menu')}
        </button>
        <div class="topbar-title">
          <span class="crumb" data-topbar-crumb>Inicio</span>
          <h1 data-topbar-title>Panel</h1>
        </div>
        <div class="topbar-right">
          <span class="topbar-date">${icon('calendar')} <span data-today>${
            state.hoy ? escapeHtml(fmtDateLong(state.hoy)) : ''
          }</span></span>
          <button class="theme-toggle" type="button" data-theme-toggle aria-label="Cambiar tema" title="Cambiar tema">
            <span data-theme-icon aria-hidden="true"></span><span class="theme-toggle-label" data-theme-label>Modo oscuro</span>
          </button>
          <div class="user-menu">
            <button class="user-chip" type="button" id="user-chip" aria-haspopup="menu" aria-expanded="false">
              ${avatar(user)}
              <span>
                <strong>${escapeHtml(personName(user))}</strong>
                <small>${escapeHtml(ROLE_LABEL[user.rol] || user.rol)}</small>
              </span>
              ${icon('chevron-down')}
            </button>
            <div class="user-dropdown" id="user-dropdown" hidden>
              <div class="drop-head">
                <strong>${escapeHtml(personName(user))}</strong>
                <small>${escapeHtml(user.email)}</small>
              </div>
            </div>
          </div>
        </div>
      </header>

      <main class="view" id="view"></main>
    </div>

    <nav class="bottom-nav" aria-label="Navegación rápida">
      ${mobileItems.map((route) => navLink(route, { mobile: true })).join('')}
    </nav>
  </div>`;

  window.AppTheme?.refresh();

  viewRoot = app.querySelector('#view');

  app.querySelector('#mobile-menu')?.addEventListener('click', () => toggleSidebar(true));
  app.querySelector('#sidebar-overlay')?.addEventListener('click', () => closeSidebar());
  app.querySelector('#sidebar-install')?.addEventListener('click', (event) =>
    doInstall(event.currentTarget),
  );
  app.querySelector('#sidebar-logout')?.addEventListener('click', () => logout());
  app.querySelector('#user-chip')?.addEventListener('click', (event) => {
    event.stopPropagation();
    toggleUserMenu();
  });
  app.querySelectorAll('.sidebar a[data-nav]').forEach((link) => {
    link.addEventListener('click', () => closeSidebar());
  });
  app.querySelectorAll('.bottom-nav a[data-nav]').forEach((link) => {
    link.addEventListener('click', () => window.Android?.haptic?.());
  });
  app.querySelector('.sidebar-action[href]')?.addEventListener('click', () => closeSidebar());
  document.addEventListener('click', onDocumentClick);
  document.addEventListener('keydown', onDocumentKey);

  updateBranding();
  updateChrome();
  updateInstallUI();
  refreshPending();
}

function toggleSidebar(open) {
  const shell = document.getElementById('app-shell');
  if (!shell) return;
  shell.classList.toggle('sidebar-open', open);
  document.body.style.overflow = open ? 'hidden' : '';
}

function closeSidebar() {
  const shell = document.getElementById('app-shell');
  if (shell?.classList.contains('sidebar-open')) {
    shell.classList.remove('sidebar-open');
    document.body.style.overflow = '';
  }
}

function toggleUserMenu(force) {
  const dropdown = document.getElementById('user-dropdown');
  const chip = document.getElementById('user-chip');
  if (!dropdown || !chip) return;
  const open = force ?? dropdown.hidden;
  dropdown.hidden = !open;
  chip.setAttribute('aria-expanded', open ? 'true' : 'false');
}

function closeUserMenu() {
  toggleUserMenu(false);
}

function onDocumentClick(event) {
  if (!event.target.closest('.user-menu')) closeUserMenu();
}

function onDocumentKey(event) {
  if (event.key === 'Escape') {
    closeUserMenu();
    closeSidebar();
  }
}

/* ------------------------------------------------------------------ sesión */

function renderLoginScreen(message = '') {
  if (typeof currentCleanup === 'function') {
    try {
      currentCleanup();
    } catch {
      /* noop */
    }
  }
  currentCleanup = null;
  viewRoot = null;
  currentRoute = '';
  document.removeEventListener('click', onDocumentClick);
  document.removeEventListener('keydown', onDocumentKey);
  app.innerHTML = '';
  document.body.style.overflow = '';
  document.title = `Ingresar · ${muniName()}`;
  renderLogin(app, {
    onLogin(data) {
      onLogin(data);
    },
  });
  if (message) toast(message, 'warn');
}

function onLogin(data) {
  setSession(data);
  state.onUnauthorized = handleUnauthorized;
  if (location.hash !== '#/panel') history.replaceState(null, '', '#/panel');
  renderShell();
  handleRoute();
}

async function logout({ ask = true } = {}) {
  if (ask) {
    const ok = await confirmDialog({
      title: 'Cerrar sesión',
      message: 'Se cerrará tu sesión en este dispositivo. ¿Deseas continuar?',
      confirmText: 'Cerrar sesión',
      danger: true,
    });
    if (!ok) return;
  }
  try {
    await api('/api/auth/logout', { method: 'POST', quiet: true });
  } catch {
    /* la sesión local se limpia igual */
  }
  state.user = null;
  state.pendingCount = 0;
  state.installPrompt = null;
  history.replaceState(null, '', location.pathname);
  renderLoginScreen('Tu sesión se cerró correctamente.');
}

function handleUnauthorized() {
  if (app.querySelector('.auth-page')) return;
  state.user = null;
  state.pendingCount = 0;
  renderLoginScreen('Tu sesión expiró. Ingresa nuevamente.');
}

/* ------------------------------------------------------------------ instalación */

function isAndroidDevice() {
  return /Android/i.test(navigator.userAgent);
}

function updateInstallUI() {
  const button = document.getElementById('sidebar-install');
  if (!button) return;
  if (isStandalone()) {
    button.hidden = true;
    return;
  }
  button.hidden = false;
  button.disabled = false;
  const label = button.querySelector('span');
  if (label) {
    label.textContent = isAndroidDevice()
      ? 'Descargar app'
      : state.installPrompt ? 'Instalar aplicación' : 'Cómo instalar la app';
  }
}

async function doInstall(button) {
  if (isAndroidDevice()) {
    const download = document.createElement('a');
    download.href = '/downloads/asistemuni.apk';
    download.download = 'AsisteMuni.apk';
    document.body.append(download);
    download.click();
    download.remove();
    toast('Descarga iniciada. Abre el archivo APK para instalar la app.', 'success');
    return;
  }

  const prompt = state.installPrompt;
  if (!prompt) {
    toast(
      'Abre el menú del navegador y elige “Instalar aplicación” o “Añadir a pantalla de inicio”.',
      'info',
    );
    return;
  }
  setButtonLoading(button, true);
  try {
    prompt.prompt();
    const choice = await prompt.userChoice;
    if (choice?.outcome === 'accepted') {
      toast('Aplicación instalada correctamente.', 'success');
    }
  } catch {
    toast('No se pudo iniciar la instalación desde aquí. Usa el menú del navegador.', 'warn');
  } finally {
    state.installPrompt = null;
    setButtonLoading(button, false);
    updateInstallUI();
  }
}

function setupInstall() {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    state.installPrompt = event;
    updateInstallUI();
  });
  window.addEventListener('appinstalled', () => {
    state.installPrompt = null;
    updateInstallUI();
    toast('AsisteMuni se instaló en tu dispositivo.', 'success');
  });
}

/* ------------------------------------------------------------------ arranque */

async function boot() {
  if (booted) return;
  booted = true;
  if (isNativeAndroidApp()) {
    document.body.classList.add('native-android');
  }
  setupInstall();
  registerServiceWorker();

  window.addEventListener('hashchange', () => handleRoute());
  window.addEventListener('offline', () =>
    toast('Estás sin conexión. Algunas acciones no estarán disponibles.', 'warn'),
  );
  window.addEventListener('online', () => toast('Conexión restablecida.', 'success'));

  try {
    const data = await api('/api/auth/me', { quiet: true });
    if (!data?.user) throw new Error('Sin sesión');
    setSession(data);
    state.onUnauthorized = handleUnauthorized;
    renderShell();
    await handleRoute();
  } catch {
    renderLoginScreen();
  }
}

boot();
