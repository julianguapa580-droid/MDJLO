/* AsisteMuni · perfil y seguridad de la cuenta */

import {
  api,
  state,
  escapeHtml,
  icon,
  avatar,
  personName,
  fmtDateShort,
  fmtTime,
  badge,
  daysLabel,
  ROLE_LABEL,
  toast,
  setButtonLoading,
  showFormError,
  formValues,
  isStandalone,
  isNativeAndroidApp,
} from '../lib.js';
import { pageHead } from './shared.js';

export function renderPerfil(root, ctx) {
  const user = state.user;
  const muni = state.muni || {};
  const isPractitioner = user.rol === 'practicante';
  const install = state.installPrompt;
  const installed = isStandalone();

  const scheduleLine = user.horario_nombre
    ? `${user.horario_nombre} · ${fmtTime(user.hora_entrada)} a ${fmtTime(user.hora_salida)}`
    : 'Sin horario asignado';
  const periodLine =
    user.fecha_inicio || user.fecha_fin
      ? `${user.fecha_inicio ? fmtDateShort(user.fecha_inicio) : '—'} — ${
          user.fecha_fin ? fmtDateShort(user.fecha_fin) : 'sin fecha fin'
        }`
      : 'No aplica';

  root.innerHTML = `
    ${pageHead({
      eyebrow: 'Cuenta personal',
      title: 'Mi perfil',
      subtitle: 'Revisa tus datos, cambia tu contraseña y administra la instalación de la aplicación.',
      actions: '',
    })}

    <div class="profile-grid">
      <div class="dash-stack">
        <section class="card profile-hero">
          ${avatar(user)}
          <div>
            <h2>${escapeHtml(personName(user))}</h2>
            <p>${escapeHtml(ROLE_LABEL[user.rol] || user.rol)} · ${escapeHtml(
              user.area_nombre || 'Coordinación del programa',
            )}</p>
            <div class="profile-tags">
              ${badge(user.estado)}
              <span class="badge badge-neutral no-dot">${escapeHtml(user.dni)}</span>
              <span class="badge badge-neutral no-dot">${escapeHtml(user.email)}</span>
            </div>
          </div>
        </section>

        <section class="card section-card">
          <div class="card-head">
            <div>
              <h2 class="card-title">Datos registrados</h2>
              <p class="card-sub">Si algún dato es incorrecto, comunícate con Recursos Humanos.</p>
            </div>
          </div>
          <div class="detail-list">
            <div class="detail-row"><span>Correo electrónico</span><span>${escapeHtml(
              user.email,
            )}</span></div>
            <div class="detail-row"><span>DNI</span><span>${escapeHtml(user.dni)}</span></div>
            <div class="detail-row"><span>Teléfono</span><span>${escapeHtml(
              user.telefono || '—',
            )}</span></div>
            ${
              isPractitioner
                ? `<div class="detail-row"><span>Universidad / instituto</span><span>${escapeHtml(
                    user.universidad || '—',
                  )}</span></div>
                   <div class="detail-row"><span>Carrera</span><span>${escapeHtml(
                     user.carrera || '—',
                   )}</span></div>`
                : ''
            }
            ${
              !isPractitioner && user.carrera
                ? `<div class="detail-row"><span>Cargo</span><span>${escapeHtml(
                    user.carrera,
                  )}</span></div>`
                : ''
            }
            <div class="detail-row"><span>Área</span><span>${escapeHtml(
              user.area_nombre || (user.rol === 'supervisor' ? 'Todas las áreas' : '—'),
            )}</span></div>
            ${
              isPractitioner || user.horario_nombre
                ? `<div class="detail-row"><span>Horario</span><span>${escapeHtml(
                    scheduleLine,
                  )}</span></div>`
                : ''
            }
            ${
              isPractitioner
                ? `<div class="detail-row"><span>Días de prácticas</span><span>${escapeHtml(
                    daysLabel(user.dias),
                  )}</span></div>
                   <div class="detail-row"><span>Tolerancia</span><span>${
                     user.tolerancia_min ?? 0
                   } minutos</span></div>
                   <div class="detail-row"><span>Periodo de prácticas</span><span>${escapeHtml(
                     periodLine,
                   )}</span></div>`
                : ''
            }
          </div>
        </section>

        <section class="card section-card">
          <div class="card-head">
            <div>
              <h2 class="card-title">Seguridad de la cuenta</h2>
              <p class="card-sub">Usa una contraseña distinta a la de otros servicios y cámbiala periódicamente.</p>
            </div>
          </div>
          <form id="password-form" class="form-grid" novalidate>
            <div class="field span-2">
              <label for="pw-actual">Contraseña actual</label>
              <input class="input" type="password" id="pw-actual" name="actual" autocomplete="current-password" required>
            </div>
            <div class="field">
              <label for="pw-nueva">Nueva contraseña</label>
              <input class="input" type="password" id="pw-nueva" name="nueva" minlength="8" maxlength="72"
                autocomplete="new-password" required>
              <span class="hint">Mínimo 8 caracteres.</span>
            </div>
            <div class="field">
              <label for="pw-confirm">Repetir nueva contraseña</label>
              <input class="input" type="password" id="pw-confirm" name="confirmar" minlength="8" maxlength="72"
                autocomplete="new-password" required>
            </div>
            <div class="span-2 form-actions" style="margin:0">
              <button class="btn btn-primary" type="submit" id="pw-save">${icon(
                'lock',
              )} Actualizar contraseña</button>
            </div>
          </form>
        </section>
      </div>

      <div class="dash-stack">
        <section class="card section-card">
          <div class="card-head">
            <div>
              <h2 class="card-title">Aplicación instalable</h2>
              <p class="card-sub">Accede más rápido desde tu celular o computadora.</p>
            </div>
          </div>
          <div class="install-box">
            ${icon('smartphone')}
            <div>
              <strong>${
                installed ? 'La aplicación está instalada' : 'Instala AsisteMuni en tu dispositivo'
              }</strong>
              <p>${
                installed
                  ? 'Estás usando la aplicación instalada. Puedes abrirla desde tu pantalla de inicio.'
                  : 'Agrega el sistema a tu pantalla de inicio para abrirlo sin buscar la dirección web. En iPhone usa Compartir → Añadir a pantalla de inicio.'
              }</p>
            </div>
          </div>
          ${
            !installed
              ? `<button class="btn btn-soft btn-sm btn-block" type="button" id="prof-install" style="margin-top:12px">
                  ${icon('download')} ${
                    install ? 'Instalar aplicación' : 'Cómo instalar desde el navegador'
                  }
                </button>`
              : ''
          }
        </section>

        ${
          isNativeAndroidApp()
            ? `<section class="card section-card">
          <div class="card-head">
            <div>
              <h2 class="card-title">Servidor de la aplicación</h2>
              <p class="card-sub">Dirección del sistema municipal que abre esta app.</p>
            </div>
          </div>
          <div class="detail-list">
            <div class="detail-row"><span>Dirección actual</span><span>${escapeHtml(
              window.Android?.getServerUrl?.() || 'No disponible',
            )}</span></div>
          </div>
          <button class="btn btn-soft btn-sm btn-block" type="button" id="prof-server" style="margin-top:12px">
            ${icon('settings')} Cambiar servidor
          </button>
        </section>`
            : ''
        }

        <section class="card section-card">
          <div class="card-head">
            <div>
              <h2 class="card-title">Datos del sistema</h2>
              <p class="card-sub">Información de la instancia municipal.</p>
            </div>
          </div>
          <div class="detail-list">
            <div class="detail-row"><span>Municipalidad</span><span>${escapeHtml(
              muni.muni_nombre || 'Municipalidad',
            )}</span></div>
            <div class="detail-row"><span>Siglas</span><span>${escapeHtml(
              muni.muni_siglas || '—',
            )}</span></div>
            <div class="detail-row"><span>Central telefónica</span><span>${escapeHtml(
              muni.muni_telefono || '—',
            )}</span></div>
            <div class="detail-row"><span>Correo de contacto</span><span>${escapeHtml(
              muni.muni_correo || '—',
            )}</span></div>
            <div class="detail-row"><span>Zona horaria oficial</span><span>${escapeHtml(
              state.tz || 'America/Lima',
            )}</span></div>
            <div class="detail-row"><span>Versión</span><span>AsisteMuni 1.0</span></div>
          </div>
        </section>

        ${isNativeAndroidApp() ? '' : `<section class="card section-card">
          <div class="card-head">
            <div>
              <h2 class="card-title">Acceso público</h2>
            </div>
          </div>
          <a class="btn btn-ghost btn-block" href="/">${icon(
            'external',
          )} Ir al sitio público</a>
        </section>`}
      </div>
    </div>`;

  root.querySelector('#prof-server')?.addEventListener('click', () => {
    if (typeof window.Android?.openSettings === 'function') {
      window.Android.openSettings();
    } else {
      toast('Esta opción solo está disponible en la aplicación Android.', 'warn');
    }
  });

  root.querySelector('#prof-install')?.addEventListener('click', async (event) => {
    const button = event.currentTarget;
    const prompt = state.installPrompt;
    if (!prompt) return;
    setButtonLoading(button, true);
    try {
      prompt.prompt();
      const choice = await prompt.userChoice;
      if (choice?.outcome === 'accepted') {
        toast('Aplicación instalada. Búscala en tu pantalla de inicio.', 'success');
      }
    } catch {
      toast('No se pudo iniciar la instalación. Usa el menú del navegador.', 'warn');
    } finally {
      state.installPrompt = null;
      setButtonLoading(button, false);
      ctx.refreshChrome?.();
    }
  });

  const form = root.querySelector('#password-form');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    const values = formValues(form);
    if (values.nueva !== values.confirmar) {
      showFormError(form, 'La nueva contraseña y su confirmación no coinciden.');
      return;
    }
    if (values.nueva === values.actual) {
      showFormError(form, 'La nueva contraseña debe ser diferente a la actual.');
      return;
    }
    const button = root.querySelector('#pw-save');
    setButtonLoading(button, true);
    try {
      await api('/api/perfil/password', {
        method: 'PATCH',
        body: { actual: values.actual, nueva: values.nueva },
      });
      form.reset();
      toast('Contraseña actualizada correctamente.', 'success');
    } catch (error) {
      showFormError(form, error.message);
    } finally {
      setButtonLoading(button, false);
    }
  });
}
