/* AsisteMuni · ingreso al sistema */

import { api, state, escapeHtml, icon, toast, isNativeAndroidApp } from '../lib.js';

const SAVED_LOGIN_KEY = 'asistemuni_saved_login';

function loadSavedLogin() {
  try {
    if (typeof window.Android?.getSavedCredentials === 'function') {
      const nativeRaw = window.Android.getSavedCredentials();
      if (nativeRaw) {
        const parsed = JSON.parse(nativeRaw);
        if (typeof parsed?.email === 'string' && typeof parsed?.password === 'string') {
          return parsed;
        }
      }
    }
    const raw = localStorage.getItem(SAVED_LOGIN_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (typeof parsed?.email === 'string' && typeof parsed?.password === 'string') {
      return parsed;
    }
  } catch {
    /* noop */
  }
  return null;
}

function saveLoginCredentials(remember, email, password) {
  try {
    if (remember) {
      localStorage.setItem(SAVED_LOGIN_KEY, JSON.stringify({ email, password }));
      window.Android?.saveCredentials?.(email, password);
    } else {
      localStorage.removeItem(SAVED_LOGIN_KEY);
      window.Android?.clearCredentials?.();
    }
  } catch {
    /* noop */
  }
}

function logoMark(size = 42) {
  return `<span class="brand-mark" data-brand-mark style="width:${size}px;height:${size}px">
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

function applyBrandImages(muni) {
  state.muni = { ...(state.muni || {}), ...muni };
  const logo = muni?.muni_logo || '';
  document.body.style.setProperty(
    '--muni-background',
    muni?.muni_fondo ? `url("${muni.muni_fondo}")` : 'none',
  );
  document.querySelectorAll('[data-brand-image]').forEach((image) => {
    image.hidden = !logo;
    if (logo) image.src = logo;
    image.closest('.brand-mark')?.classList.toggle('has-custom', Boolean(logo));
  });
  document.querySelectorAll('[data-brand-icon]').forEach((link) => {
    link.href = logo || '/icons/icon.svg';
    if (logo) link.removeAttribute('type');
    else link.type = 'image/svg+xml';
  });
  document.querySelectorAll('[data-brand-apple]').forEach((link) => {
    link.href = logo?.endsWith('.png') ? logo : '/icons/apple-touch-icon.png';
  });
}

export function renderLogin(root, ctx) {
  const nativeApp = isNativeAndroidApp();
  root.innerHTML = `<div class="auth-page">
    <aside class="auth-brand">
      ${nativeApp ? '<div class="brand">' : '<a class="brand" href="/" aria-label="Volver al sitio de la municipalidad">'}
        ${logoMark()}
        <span class="brand-text">
          <strong data-login-muni>Municipalidad Distrital de Santa Rosa</strong>
          <small>Programa de prácticas</small>
        </span>
      ${nativeApp ? '</div>' : '</a>'}

      <div class="auth-hero">
        <span class="eyebrow light">Sistema de asistencia</span>
        <h1>Tu jornada, <em>en orden.</em></h1>
        <p class="auth-lead">
          Marca tu ingreso y salida desde el celular. Consulta tus horas, envía justificaciones y
          descarga tu constancia sin papeles sueltos.
        </p>
        <ul class="auth-features">
          <li><span class="tick">${icon('check')}</span> Hora oficial registrada por el servidor municipal</li>
          <li><span class="tick">${icon('check')}</span> Acceso seguro según tu rol</li>
          <li><span class="tick">${icon('check')}</span> Disponible también como aplicación instalable</li>
        </ul>
      </div>

      <div class="auth-brand-foot">
        <div><strong data-login-stat="practicantes">11</strong><span>Practicantes</span></div>
        <div><strong data-login-stat="areas">6</strong><span>Áreas</span></div>
        <div><strong><span data-login-stat="horasMes">910</span> h</strong><span>Este mes</span></div>
      </div>
    </aside>

    <section class="auth-panel">
      <div class="login-card">
        <div class="login-head">
          <span class="eyebrow">Acceso al sistema</span>
          <h2>Bienvenido de vuelta.</h2>
          <p>Ingresa con la cuenta que te entregó Recursos Humanos.</p>
        </div>

        <form class="login-form" id="login-form" novalidate>
          <div class="login-error" id="login-error" role="alert"></div>
          <div class="field">
            <label for="login-email">Correo electrónico</label>
            <input class="input" type="email" id="login-email" name="email" autocomplete="username"
              inputmode="email" placeholder="nombre@municipalidad.gob.pe" required autofocus>
          </div>
          <div class="field">
            <label for="login-password">Contraseña</label>
            <div class="input-wrap">
              <input class="input" type="password" id="login-password" name="password"
                autocomplete="current-password" placeholder="Tu contraseña" required>
              <button class="toggle-pass" type="button" data-toggle-pass aria-label="Mostrar contraseña">
                ${icon('eye')}
              </button>
            </div>
          </div>
          <label class="remember-check">
            <input type="checkbox" id="login-remember" name="remember">
            <span>Recordar correo y contraseña</span>
          </label>
          <button class="btn btn-primary btn-lg btn-block" type="submit" id="login-submit">
            <span class="btn-label">Ingresar al sistema</span>
            ${icon('arrow-right')}
          </button>
          <div class="login-help">
            <a class="forgot-password-link" href="mailto:practicas@santarosa.gob.pe?subject=Recuperar%20acceso%20al%20sistema">¿Olvidaste tu contraseña?</a>
          </div>
        </form>

        ${nativeApp ? '' : `<p class="login-foot">
          Al ingresar aceptas el uso responsable de la información municipal.<br>
          <a href="/">Volver al sitio del programa</a> · <a href="/app.html">Recargar aplicación</a>
        </p>`}
      </div>
    </section>
  </div>`;

  const form = root.querySelector('#login-form');
  const errorBox = root.querySelector('#login-error');
  const submit = root.querySelector('#login-submit');
  const rememberBox = root.querySelector('#login-remember');

  const saved = loadSavedLogin();
  if (saved) {
    form.email.value = saved.email;
    form.password.value = saved.password;
    rememberBox.checked = true;
  }

  rememberBox?.addEventListener('change', () => {
    if (!rememberBox.checked) saveLoginCredentials(false);
  });

  const showError = (message) => {
    errorBox.innerHTML = `${icon('alert')}<span>${escapeHtml(message)}</span>`;
    errorBox.classList.add('show');
  };

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    errorBox.classList.remove('show');
    if (!form.reportValidity()) return;
    submit.disabled = true;
    submit.classList.add('loading');
    try {
      const email = form.email.value.trim();
      const password = form.password.value;
      const data = await api('/api/auth/login', {
        method: 'POST',
        body: { email, password },
        quiet: true,
      });
      submit.classList.remove('loading');
      saveLoginCredentials(Boolean(rememberBox?.checked), email, password);
      ctx.onLogin(data);
    } catch (error) {
      submit.disabled = false;
      submit.classList.remove('loading');
      showError(error.message);
      form.password.select();
    }
  });

  root.querySelectorAll('[data-toggle-pass]').forEach((button) => {
    button.addEventListener('click', () => {
      const input = root.querySelector('#login-password');
      const showing = input.type === 'text';
      input.type = showing ? 'password' : 'text';
      button.innerHTML = icon(showing ? 'eye' : 'eye-off');
      button.setAttribute('aria-label', showing ? 'Mostrar contraseña' : 'Ocultar contraseña');
    });
  });

  api('/api/publico', { quiet: true })
    .then((data) => {
      if (!root.isConnected) return;
      const muni = data.muni || {};
      applyBrandImages(muni);
      const name = muni.muni_nombre || 'Municipalidad Distrital de Santa Rosa';
      root.querySelectorAll('[data-login-muni]').forEach((node) => {
        node.textContent = name;
      });
      document.title = `Ingresar · ${name}`;
      root.querySelectorAll('[data-login-stat="practicantes"]').forEach((node) => {
        node.textContent = String(data.stats?.practicantes ?? 11);
      });
      root.querySelectorAll('[data-login-stat="areas"]').forEach((node) => {
        node.textContent = String(data.stats?.areas ?? 6);
      });
      root.querySelectorAll('[data-login-stat="horasMes"]').forEach((node) => {
        node.textContent = String(Math.round(data.stats?.horasMes ?? 0));
      });
      if (muni.muni_correo) {
        root.querySelectorAll('a[href^="mailto:"]').forEach((link) => {
          if (link.getAttribute('href').includes('subject=')) {
            link.setAttribute(
              'href',
              `mailto:${muni.muni_correo}?subject=Recuperar%20acceso%20al%20sistema`,
            );
          } else {
            link.setAttribute('href', `mailto:${muni.muni_correo}`);
          }
        });
      }
      if (data.ahora) state.ahora = data.ahora;
    })
    .catch(() => {});

  const offline = () => {
    if (!navigator.onLine) toast('Estás sin conexión. Necesitas internet para ingresar.', 'warn');
  };
  window.addEventListener('offline', offline, { once: true });
}
