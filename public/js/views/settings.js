/* AsisteMuni · configuración */

import {
  api,
  state,
  escapeHtml,
  icon,
  daysLabel,
  toast,
  setButtonLoading,
  showFormError,
  loadingView,
  openModal,
  formValues,
  getPosition,
  confirmDialog,
  isNativeAndroidApp,
} from '../lib.js';
import { pageHead, DAYS } from './shared.js';

const TABS = [
  ['muni', 'Municipalidad', 'building'],
  ['horarios', 'Horarios', 'clock'],
  ['areas', 'Áreas', 'grid'],
  ['catalogos', 'Catálogos', 'clipboard'],
];

export async function renderConfiguracion(root, ctx) {
  if (state.user.rol !== 'admin') {
    ctx.navigate('#/panel');
    return;
  }
  root.innerHTML = loadingView();
  let config = await api('/api/config');
  if (!root.isConnected) return;
  let tab = 'muni';

  root.innerHTML = `
    ${pageHead({
      eyebrow: 'Administración',
      title: 'Configuración',
      subtitle: 'Personaliza los datos de la municipalidad, los horarios y las áreas del programa.',
      actions: isNativeAndroidApp() ? '' : `<a class="btn btn-secondary btn-sm" href="/" target="_blank" rel="noopener">${icon(
        'external',
      )} Ver sitio público</a>`,
    })}

    <div class="tabs settings-tabs" id="config-tabs">
      ${TABS.map(
        ([value, label, iconName]) => `<button class="tab ${value === tab ? 'active' : ''}" type="button"
          data-config-tab="${value}">${icon(iconName)} ${label}</button>`,
      ).join('')}
    </div>

    <div id="config-content"></div>`;

  const content = root.querySelector('#config-content');

  root.querySelector('#config-tabs')?.addEventListener('click', (event) => {
    const button = event.target.closest('[data-config-tab]');
    if (!button) return;
    tab = button.dataset.configTab;
    paint();
  });

  async function reloadConfig() {
    config = await api('/api/config');
    if (!root.isConnected) return;
    paint();
  }

  function paint() {
    root.querySelectorAll('[data-config-tab]').forEach((button) => {
      button.classList.toggle('active', button.dataset.configTab === tab);
    });
    if (tab === 'muni') paintMuni();
    else if (tab === 'horarios') paintHorarios();
    else if (tab === 'areas') paintAreas();
    else paintCatalogos();
  }

  function paintMuni() {
    const settings = config.settings || {};
    const checked = settings.requerir_ubicacion === '1';
    content.innerHTML = `<section class="card settings-card">
      <div class="settings-section-head">
        <h2>Datos de la municipalidad</h2>
        <p>Estos datos aparecen en el sitio público, la aplicación y las constancias de prácticas.</p>
      </div>
      <form class="settings-form" id="muni-form" novalidate>
        <div class="form-grid">
          <div class="field span-2">
            <label for="cf-name">Nombre de la municipalidad</label>
            <input class="input" id="cf-name" name="muni_nombre" value="${escapeHtml(
              settings.muni_nombre || '',
            )}" maxlength="120" required>
          </div>
          <div class="field">
            <label for="cf-siglas">Siglas</label>
            <input class="input" id="cf-siglas" name="muni_siglas" value="${escapeHtml(
              settings.muni_siglas || '',
            )}" maxlength="12" required>
          </div>
          <div class="field">
            <label for="cf-phone">Teléfono</label>
            <input class="input" id="cf-phone" name="muni_telefono" value="${escapeHtml(
              settings.muni_telefono || '',
            )}" maxlength="30">
          </div>
          <div class="field span-2">
            <label for="cf-address">Dirección</label>
            <input class="input" id="cf-address" name="muni_direccion" value="${escapeHtml(
              settings.muni_direccion || '',
            )}" maxlength="180">
          </div>
          <div class="field">
            <label for="cf-email">Correo de contacto</label>
            <input class="input" type="email" id="cf-email" name="muni_correo" value="${escapeHtml(
              settings.muni_correo || '',
            )}" maxlength="160" required>
          </div>
          <div class="field">
            <label for="cf-schedule">Horario de atención</label>
            <input class="input" id="cf-schedule" name="muni_horario" value="${escapeHtml(
              settings.muni_horario || '',
            )}" maxlength="120">
          </div>
        </div>

        <hr class="divider">

        <div class="field" style="max-width:420px;margin-bottom:18px">
          <label for="cf-contrast">Contraste de color del sitio y la app</label>
          <select class="select" id="cf-contrast" name="contraste_color">
            <option value="normal" ${settings.contraste_color !== 'alto' ? 'selected' : ''}>Normal</option>
            <option value="alto" ${settings.contraste_color === 'alto' ? 'selected' : ''}>Alto contraste</option>
          </select>
          <small class="hint">Se aplica en los modos claro y oscuro, tanto en el sitio público como en la aplicación.</small>
        </div>

        <div class="switch-row">
          <div class="grow">
            <strong>Ubicación obligatoria al marcar</strong>
            <small>El practicante deberá activar el GPS de su celular y permitir la ubicación para registrar su asistencia. Si configuras las coordenadas, además se valida que esté dentro del radio.</small>
          </div>
          <label class="switch">
            <input type="checkbox" id="cf-geo" name="requerir_ubicacion" ${checked ? 'checked' : ''}>
            <span></span>
          </label>
        </div>

        <div class="switch-row">
          <div class="grow">
            <strong>Verificación biométrica obligatoria al marcar</strong>
            <small>En cada entrada y salida, el dispositivo solicitará su verificación (rostro o huella, según el equipo; podría usar su método de desbloqueo como alternativa). Cada practicante debe registrar primero su dispositivo. El sistema no guarda imágenes biométricas.</small>
          </div>
          <label class="switch">
            <input type="checkbox" id="cf-biometria" name="requerir_biometria" ${settings.requerir_biometria === '1' ? 'checked' : ''}>
            <span></span>
          </label>
        </div>

        <div class="geo-box ${checked ? '' : 'hidden'}" id="cf-geo-fields">
          <p class="small muted" style="margin-bottom:10px">Coordenadas del local municipal y radio permitido para la marcación. Si dejas la latitud y longitud vacías, solo se exigirá activar la ubicación, sin validar el radio.</p>
          <div class="geo-fields">
            <div class="field">
              <label for="cf-lat">Latitud</label>
              <input class="input" id="cf-lat" name="oficina_lat" value="${escapeHtml(
                settings.oficina_lat || '',
              )}" inputmode="decimal" placeholder="-12.123456">
            </div>
            <div class="field">
              <label for="cf-lng">Longitud</label>
              <input class="input" id="cf-lng" name="oficina_lng" value="${escapeHtml(
                settings.oficina_lng || '',
              )}" inputmode="decimal" placeholder="-77.123456">
            </div>
            <div class="field">
              <label for="cf-radius">Radio (m)</label>
              <input class="input" id="cf-radius" name="radio_m" type="number" min="20" max="5000" step="10" value="${escapeHtml(
                settings.radio_m || '200',
              )}">
            </div>
          </div>
          <button class="btn btn-secondary btn-sm" type="button" id="cf-locate" style="margin-top:10px">
            ${icon('pin')} Usar mi ubicación actual
          </button>
        </div>

        <div class="form-actions">
          <button class="btn btn-primary" type="submit" id="cf-save">${icon('check')} Guardar cambios</button>
        </div>
      </form>
    </section>
    <section class="card settings-card branding-card" style="margin-top:16px">
      <div class="settings-section-head">
        <h2>Imagen de marca</h2>
        <p>Personaliza el ícono y el fondo del sitio público y la aplicación.</p>
      </div>
      <div class="branding-grid">
        <form class="branding-item" id="brand-logo-form">
          <h3>Ícono / logo</h3>
          <div class="brand-preview logo-preview">${settings.muni_logo ? `<img src="${escapeHtml(settings.muni_logo)}" alt="Vista previa del logo" data-brand-preview="logo">` : '<span data-brand-empty="logo">Sin imagen personalizada</span><img data-brand-preview="logo" alt="Vista previa del logo" hidden>'}</div>
          <input class="input" type="file" id="brand-logo-file" accept="image/png,image/jpeg,image/webp">
          <small class="hint">PNG, JPG o WebP · máximo 2 MB. Si ya instalaste la app, desinstálala y vuelve a instalarla para que el nuevo ícono se aplique en el teléfono.</small>
          <div class="flex gap-8">
            <button class="btn btn-primary btn-sm" type="button" data-brand-upload="logo">${icon('upload')} Subir logo</button>
            <button class="btn btn-secondary btn-sm" type="button" data-brand-remove="logo" ${settings.muni_logo ? '' : 'hidden'}>Quitar</button>
          </div>
        </form>
        <form class="branding-item" id="brand-background-form">
          <h3>Fondo</h3>
          <div class="brand-preview background-preview" ${settings.muni_fondo ? `style="background-image:url('${escapeHtml(settings.muni_fondo)}')"` : ''} data-brand-background-preview>
            ${settings.muni_fondo ? '' : '<span data-brand-empty="fondo">Sin fondo personalizado</span>'}
          </div>
          <input class="input" type="file" id="brand-background-file" accept="image/png,image/jpeg,image/webp">
          <small class="hint">PNG, JPG o WebP · máximo 4 MB</small>
          <div class="flex gap-8">
            <button class="btn btn-primary btn-sm" type="button" data-brand-upload="fondo">${icon('upload')} Subir fondo</button>
            <button class="btn btn-secondary btn-sm" type="button" data-brand-remove="fondo" ${settings.muni_fondo ? '' : 'hidden'}>Quitar</button>
          </div>
        </form>
      </div>
      <form id="brand-error-form"></form>
    </section>
    ${
      isNativeAndroidApp()
        ? `<section class="card settings-card" style="margin-top:16px">
      <div class="settings-section-head">
        <h2>Servidor de la aplicación</h2>
        <p>Dirección del sistema municipal que abre esta app. Cámbiala si el servidor se traslada a otra dirección.</p>
      </div>
      <div class="detail-list">
        <div class="detail-row"><span>Dirección actual</span><span id="current-server">${escapeHtml(
          window.Android?.getServerUrl?.() || 'No disponible',
        )}</span></div>
      </div>
      <div class="flex gap-8" style="flex-wrap:wrap;margin-top:14px">
        <button class="btn btn-secondary" type="button" id="change-server">${icon(
          'settings',
        )} Cambiar servidor</button>
      </div>
      <small class="hint">Al guardar, la app se recargará con la nueva dirección.</small>
    </section>`
        : ''
    }
    <section class="card settings-card" style="margin-top:16px">
      <div class="settings-section-head">
        <h2>Mantenimiento</h2>
        <p>Si el ícono, los estilos o una actualización no se reflejan, limpia la caché del navegador.</p>
      </div>
      <div class="flex gap-8" style="flex-wrap:wrap">
        <button class="btn btn-secondary" type="button" id="cache-clear">${icon('refresh')} Limpiar caché y recargar</button>
      </div>
      <small class="hint">No borra tus datos ni tu sesión. Solo elimina los archivos guardados por el navegador y vuelve a cargar la aplicación.</small>
    </section>`;

    const form = content.querySelector('#muni-form');
    const brandErrorForm = content.querySelector('#brand-error-form');
    const geoSwitch = content.querySelector('#cf-geo');
    const geoFields = content.querySelector('#cf-geo-fields');
    geoSwitch?.addEventListener('change', () => {
      geoFields?.classList.toggle('hidden', !geoSwitch.checked);
    });
    content.querySelector('#cf-locate')?.addEventListener('click', async (event) => {
      const button = event.currentTarget;
      setButtonLoading(button, true);
      const position = await getPosition(8000);
      setButtonLoading(button, false);
      if (!position) {
        toast('No pudimos obtener tu ubicación. Revisa los permisos del navegador.', 'warn');
        return;
      }
      content.querySelector('#cf-lat').value = position.lat.toFixed(6);
      content.querySelector('#cf-lng').value = position.lng.toFixed(6);
      toast('Ubicación capturada. Ajusta el radio si es necesario.', 'success');
    });

    async function saveBrandImage(kind) {
      const logo = kind === 'logo';
      const input = content.querySelector(logo ? '#brand-logo-file' : '#brand-background-file');
      const button = content.querySelector(`[data-brand-upload="${kind}"]`);
      const file = input.files?.[0];
      if (!file) {
        toast('Selecciona una imagen primero.', 'warn');
        input.focus();
        return;
      }
      const maxBytes = (logo ? 2 : 4) * 1024 * 1024;
      if (file.size > maxBytes) {
        showFormError(brandErrorForm, `La imagen supera el límite de ${logo ? '2' : '4'} MB.`);
        return;
      }
      setButtonLoading(button, true);
      try {
        const dataUrl = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = () => reject(new Error('No se pudo leer la imagen.'));
          reader.readAsDataURL(file);
        });
        const data = await api('/api/config/branding', {
          method: 'POST',
          body: { kind, dataUrl },
        });
        config.settings = { ...config.settings, ...data.settings };
        state.muni = { ...(state.muni || {}), ...data.settings };
        updateBrandPreview(kind, data.settings[logo ? 'muni_logo' : 'muni_fondo']);
        ctx.refreshChrome?.();
        toast(logo ? 'Logo actualizado.' : 'Fondo actualizado.', 'success');
      } catch (error) {
        showFormError(brandErrorForm, error.message);
      } finally {
        setButtonLoading(button, false);
      }
    }

    function updateBrandPreview(kind, path) {
      const logo = kind === 'logo';
      const remove = content.querySelector(`[data-brand-remove="${kind}"]`);
      if (logo) {
        const preview = content.querySelector('[data-brand-preview="logo"]');
        const empty = content.querySelector('[data-brand-empty="logo"]');
        preview.hidden = !path;
        if (path) preview.src = path;
        if (empty) empty.hidden = Boolean(path);
      } else {
        const preview = content.querySelector('[data-brand-background-preview]');
        const empty = content.querySelector('[data-brand-empty="fondo"]');
        preview.style.backgroundImage = path ? `url("${path}")` : '';
        if (empty) empty.hidden = Boolean(path);
      }
      remove.hidden = !path;
    }

    content.querySelectorAll('[data-brand-upload]').forEach((button) => {
      button.addEventListener('click', () => saveBrandImage(button.dataset.brandUpload));
    });
    content.querySelectorAll('[data-brand-remove]').forEach((button) => {
      button.addEventListener('click', async () => {
        const kind = button.dataset.brandRemove;
        setButtonLoading(button, true);
        try {
          const data = await api(`/api/config/branding/${kind}`, { method: 'DELETE' });
          config.settings = { ...config.settings, ...data.settings };
          state.muni = { ...(state.muni || {}), ...data.settings };
          updateBrandPreview(kind, '');
          content.querySelector(kind === 'logo' ? '#brand-logo-file' : '#brand-background-file').value = '';
          ctx.refreshChrome?.();
          toast(kind === 'logo' ? 'Logo personalizado quitado.' : 'Fondo personalizado quitado.', 'success');
        } catch (error) {
          showFormError(brandErrorForm, error.message);
        } finally {
          setButtonLoading(button, false);
        }
      });
    });

    content.querySelector('#change-server')?.addEventListener('click', () => {
      if (typeof window.Android?.openSettings === 'function') {
        window.Android.openSettings();
      } else {
        toast('Esta opción solo está disponible en la aplicación Android.', 'warn');
      }
    });

    content.querySelector('#cache-clear')?.addEventListener('click', async (event) => {
      const button = event.currentTarget;
      const confirmed = await confirmDialog({
        title: 'Limpiar caché',
        message:
          'Se eliminarán los archivos guardados por el navegador y la aplicación se recargará. No se borran tus datos ni tu sesión.',
        confirmText: 'Limpiar y recargar',
      });
      if (!confirmed) return;
      setButtonLoading(button, true);
      try {
        if ('caches' in window) {
          const keys = await caches.keys();
          await Promise.all(keys.map((key) => caches.delete(key)));
        }
        if ('serviceWorker' in navigator) {
          const registrations = await navigator.serviceWorker.getRegistrations();
          await Promise.all(registrations.map((registration) => registration.unregister()));
        }
      } catch {
        /* La recarga se hace igual aunque falle algún paso. */
      } finally {
        location.reload();
      }
    });

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!form.reportValidity()) return;
      const values = formValues(form);
      const payload = {
        muni_nombre: values.muni_nombre,
        muni_siglas: values.muni_siglas,
        muni_direccion: values.muni_direccion || '',
        muni_telefono: values.muni_telefono || '',
        muni_correo: values.muni_correo,
        muni_horario: values.muni_horario || '',
        contraste_color: values.contraste_color || 'normal',
        requerir_ubicacion: Boolean(values.requerir_ubicacion),
        requerir_biometria: Boolean(values.requerir_biometria),
      };
      payload.oficina_lat = values.oficina_lat ?? '';
      payload.oficina_lng = values.oficina_lng ?? '';
      if (values.radio_m !== '') payload.radio_m = values.radio_m;

      const button = content.querySelector('#cf-save');
      setButtonLoading(button, true);
      try {
        const data = await api('/api/config', { method: 'PATCH', body: payload });
        state.muni = { ...(state.muni || {}), ...data.settings };
        config.settings = data.settings;
        window.AppTheme?.setContrast(data.settings.contraste_color);
        ctx.refreshChrome?.();
        toast('Configuración actualizada.', 'success');
      } catch (error) {
        showFormError(form, error.message);
      } finally {
        setButtonLoading(button, false);
      }
    });
  }

  function paintHorarios() {
    const horarios = config.horarios || [];
    content.innerHTML = `<section class="card settings-card">
      <div class="settings-section-head flex justify-between items-center gap-12" style="flex-wrap:wrap">
        <div>
          <h2>Horarios de prácticas</h2>
          <p>Define la jornada, la tolerancia y los días de asistencia de cada turno.</p>
        </div>
        <button class="btn btn-primary btn-sm" type="button" id="new-schedule">${icon('plus')} Nuevo horario</button>
      </div>
      ${
        horarios.length
          ? `<div class="admin-list">${horarios
              .map(
                (horario) => `<div class="admin-row">
                  <span class="icon-bubble" style="width:36px;height:36px;flex:none">${icon('clock')}</span>
                  <div class="grow">
                    <strong>${escapeHtml(horario.nombre)}</strong>
                    <small>${escapeHtml(horario.hora_entrada)} a ${escapeHtml(
                      horario.hora_salida,
                    )} · Tolerancia ${horario.tolerancia_min} min · ${escapeHtml(daysLabel(horario.dias))}</small>
                  </div>
                  <span class="count">${horario.practicantes} practicante(s)</span>
                  <button class="icon-btn" type="button" data-edit-schedule="${horario.id}" aria-label="Editar horario">${icon(
                    'edit',
                  )}</button>
                </div>`,
              )
              .join('')}</div>`
          : `<div class="empty"><div class="empty-icon">${icon('clock')}</div><h3>Sin horarios configurados</h3><p>Crea el primer horario para asignarlo a los practicantes.</p></div>`
      }
    </section>`;

    content.querySelector('#new-schedule')?.addEventListener('click', () => {
      openScheduleModal(null, { onSaved: reloadConfig });
    });
    content.querySelectorAll('[data-edit-schedule]').forEach((button) => {
      button.addEventListener('click', () => {
        const horario = horarios.find((item) => Number(item.id) === Number(button.dataset.editSchedule));
        if (horario) openScheduleModal(horario, { onSaved: reloadConfig });
      });
    });
  }

  function paintAreas() {
    const areas = config.areas || [];
    content.innerHTML = `<section class="card settings-card">
      <div class="settings-section-head flex justify-between items-center gap-12" style="flex-wrap:wrap">
        <div>
          <h2>Áreas municipales</h2>
          <p>Las áreas reciben practicantes y agrupan la asistencia en reportes y el sitio público.</p>
        </div>
        <button class="btn btn-primary btn-sm" type="button" id="new-area">${icon('plus')} Nueva área</button>
      </div>
      ${
        areas.length
          ? `<div class="admin-list">${areas
              .map(
                (area) => `<div class="admin-row">
                  <span class="color-dot" style="background:${escapeHtml(area.color || '#0d5c4a')}"></span>
                  <div class="grow">
                    <strong>${escapeHtml(area.nombre)}</strong>
                    <small>${escapeHtml(area.responsable || 'Sin responsable asignado')}</small>
                    <small>${escapeHtml(area.descripcion || '')}</small>
                  </div>
                  <span class="count">${area.practicantes} practicante(s)</span>
                  <button class="icon-btn" type="button" data-edit-area="${area.id}" aria-label="Editar área">${icon(
                    'edit',
                  )}</button>
                </div>`,
              )
              .join('')}</div>`
          : `<div class="empty"><div class="empty-icon">${icon('building')}</div><h3>Sin áreas configuradas</h3><p>Crea la primera área municipal para asignar practicantes.</p></div>`
      }
    </section>`;

    content.querySelector('#new-area')?.addEventListener('click', () => {
      openAreaModal(null, { onSaved: reloadConfig });
    });
    content.querySelectorAll('[data-edit-area]').forEach((button) => {
      button.addEventListener('click', () => {
        const area = areas.find((item) => Number(item.id) === Number(button.dataset.editArea));
        if (area) openAreaModal(area, { onSaved: reloadConfig });
      });
    });
  }

  function paintCatalogos() {
    const items = config.catalogos || [];
    const label = { universidad: 'Universidad', instituto: 'Instituto', carrera: 'Carrera' };
    content.innerHTML = `<section class="card settings-card">
      <div class="settings-section-head">
        <h2>Catálogos para practicantes</h2>
        <p>Agrega universidades, institutos y carreras. Las nuevas opciones aparecerán al registrar o editar un practicante.</p>
      </div>
      <form id="catalog-form" class="form-grid" style="align-items:end">
        <div class="field">
          <label for="catalog-type">Tipo de opción</label>
          <select class="select" id="catalog-type" name="tipo" required>
            <option value="universidad">Universidad</option>
            <option value="instituto">Instituto</option>
            <option value="carrera">Carrera</option>
          </select>
        </div>
        <div class="field">
          <label for="catalog-name">Nombre</label>
          <input class="input" id="catalog-name" name="nombre" maxlength="120" placeholder="Escribe el nombre" required>
        </div>
        <div class="field">
          <button class="btn btn-primary" id="catalog-add" type="submit">${icon('plus')} Agregar al catálogo</button>
        </div>
      </form>
      <div id="catalog-error"></div>
      <div class="admin-list" style="margin-top:20px">
        ${items.length ? items.map((item) => `<div class="admin-row">
          <div class="grow"><strong>${escapeHtml(item.nombre)}</strong><small>${label[item.tipo] || 'Opción agregada'}</small></div>
          <button class="icon-btn" type="button" data-delete-catalog="${item.id}" aria-label="Eliminar ${escapeHtml(item.nombre)}">${icon('trash')}</button>
        </div>`).join('') : '<div class="empty"><h3>Aún no agregaste opciones</h3><p>Las opciones oficiales y las ya usadas siguen disponibles en el formulario.</p></div>'}
      </div>
    </section>`;

    const form = content.querySelector('#catalog-form');
    form?.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!form.reportValidity()) return;
      const button = content.querySelector('#catalog-add');
      setButtonLoading(button, true);
      try {
        const result = await api('/api/catalogos', { method: 'POST', body: formValues(form) });
        toast(result.existente ? 'Esta opción ya estaba disponible en el catálogo.' : 'Opción agregada al catálogo.', 'success');
        await reloadConfig();
      } catch (error) {
        content.querySelector('#catalog-error').innerHTML = `<div class="form-error">${escapeHtml(error.message)}</div>`;
        setButtonLoading(button, false);
      }
    });
    content.querySelectorAll('[data-delete-catalog]').forEach((button) => {
      button.addEventListener('click', async () => {
        const item = items.find((entry) => String(entry.id) === button.dataset.deleteCatalog);
        if (!item) return;
        const confirmed = await confirmDialog({
          title: 'Quitar opción agregada',
          message: `¿Quieres quitar “${item.nombre}” del catálogo? Los datos de practicantes ya registrados no se modificarán.`,
          confirmText: 'Quitar opción',
        });
        if (!confirmed) return;
        try {
          await api(`/api/catalogos/${item.id}`, { method: 'DELETE' });
          toast('Opción quitada del catálogo.', 'success');
          await reloadConfig();
        } catch (error) { toast(error.message, 'error'); }
      });
    });
  }

  paint();
}

/* ------------------------------------------------------------------ horario */

function openScheduleModal(horario, { onSaved }) {
  const isEdit = Boolean(horario);
  const selectedDays = horario?.dias || [1, 2, 3, 4, 5];
  openModal({
    title: isEdit ? 'Editar horario' : 'Nuevo horario',
    subtitle: 'La tolerancia cuenta desde la hora de entrada.',
    body: `<form id="schedule-form" class="form-grid">
      <div class="field span-2">
        <label for="sc-name">Nombre del horario</label>
        <input class="input" id="sc-name" name="nombre" value="${escapeHtml(
          horario?.nombre || '',
        )}" maxlength="80" placeholder="Ej. Jornada mañana" required>
      </div>
      <div class="field">
        <label for="sc-in">Hora de entrada</label>
        <input class="input" type="time" id="sc-in" name="hora_entrada" value="${escapeHtml(
          horario?.hora_entrada || '08:00',
        )}" required>
      </div>
      <div class="field">
        <label for="sc-out">Hora de salida</label>
        <input class="input" type="time" id="sc-out" name="hora_salida" value="${escapeHtml(
          horario?.hora_salida || '13:00',
        )}" required>
      </div>
      <div class="field">
        <label for="sc-tolerance">Tolerancia (minutos)</label>
        <input class="input" type="number" id="sc-tolerance" name="tolerancia_min" min="0" max="120" value="${Number(
          horario?.tolerancia_min ?? 10,
        )}" required>
      </div>
      <div class="field span-2">
        <span class="field-label">Días de asistencia</span>
        <div class="flex gap-8" style="flex-wrap:wrap">
          ${DAYS.map(
            ([value, label]) => `<label class="check" style="padding:8px 11px;border:1px solid var(--line);border-radius:8px">
              <input type="checkbox" name="dias" value="${value}" ${
                selectedDays.includes(value) ? 'checked' : ''
              }> ${label}
            </label>`,
          ).join('')}
        </div>
      </div>
    </form>`,
    footer: `<button class="btn btn-secondary" type="button" data-close>Cancelar</button>
      <button class="btn btn-primary" type="button" id="sc-save">${icon('check')} ${
        isEdit ? 'Guardar cambios' : 'Crear horario'
      }</button>`,
    onMount(root, close) {
      root.querySelector('#sc-save')?.addEventListener('click', async () => {
        const form = root.querySelector('#schedule-form');
        if (!form.reportValidity()) return;
        const values = formValues(form);
        const dias = [...form.querySelectorAll('input[name="dias"]:checked')].map((input) =>
          Number(input.value),
        );
        if (!dias.length) {
          showFormError(form, 'Selecciona al menos un día de asistencia.');
          return;
        }
        if (values.hora_salida <= values.hora_entrada) {
          showFormError(form, 'La hora de salida debe ser mayor que la hora de entrada.');
          return;
        }
        const button = root.querySelector('#sc-save');
        setButtonLoading(button, true);
        try {
          const payload = {
            nombre: values.nombre,
            hora_entrada: values.hora_entrada,
            hora_salida: values.hora_salida,
            tolerancia_min: values.tolerancia_min,
            dias,
          };
          if (isEdit) await api(`/api/horarios/${horario.id}`, { method: 'PATCH', body: payload });
          else await api('/api/horarios', { method: 'POST', body: payload });
          close();
          toast(isEdit ? 'Horario actualizado.' : 'Horario creado.', 'success');
          onSaved?.();
        } catch (error) {
          setButtonLoading(button, false);
          showFormError(form, error.message);
        }
      });
    },
  });
}

/* ------------------------------------------------------------------ área */

function openAreaModal(area, { onSaved }) {
  const isEdit = Boolean(area);
  openModal({
    title: isEdit ? 'Editar área' : 'Nueva área',
    subtitle: 'El área agrupa a los practicantes y aparece en el sitio público.',
    body: `<form id="area-form" class="form-grid">
      <div class="field span-2">
        <label for="ar-name">Nombre del área</label>
        <input class="input" id="ar-name" name="nombre" value="${escapeHtml(
          area?.nombre || '',
        )}" maxlength="80" placeholder="Ej. Desarrollo Social" required>
      </div>
      <div class="field span-2">
        <label for="ar-boss">Responsable del área</label>
        <input class="input" id="ar-boss" name="responsable" value="${escapeHtml(
          area?.responsable || '',
        )}" maxlength="100" placeholder="Nombre y cargo del responsable">
      </div>
      <div class="field span-2">
        <label for="ar-desc">Descripción</label>
        <textarea class="textarea" id="ar-desc" name="descripcion" maxlength="300" placeholder="¿Qué hace esta área?">${escapeHtml(
          area?.descripcion || '',
        )}</textarea>
      </div>
      <div class="field">
        <label for="ar-color">Color del área</label>
        <input class="input" type="color" id="ar-color" name="color" value="${escapeHtml(
          area?.color || '#0d5c4a',
        )}" style="height:44px;padding:5px">
      </div>
    </form>`,
    footer: `<button class="btn btn-secondary" type="button" data-close>Cancelar</button>
      <button class="btn btn-primary" type="button" id="ar-save">${icon('check')} ${
        isEdit ? 'Guardar cambios' : 'Crear área'
      }</button>`,
    onMount(root, close) {
      root.querySelector('#ar-save')?.addEventListener('click', async () => {
        const form = root.querySelector('#area-form');
        if (!form.reportValidity()) return;
        const values = formValues(form);
        const button = root.querySelector('#ar-save');
        setButtonLoading(button, true);
        try {
          const payload = {
            nombre: values.nombre,
            responsable: values.responsable || '',
            descripcion: values.descripcion || '',
            color: values.color,
          };
          if (isEdit) await api(`/api/areas/${area.id}`, { method: 'PATCH', body: payload });
          else await api('/api/areas', { method: 'POST', body: payload });
          close();
          toast(isEdit ? 'Área actualizada.' : 'Área creada.', 'success');
          onSaved?.();
        } catch (error) {
          setButtonLoading(button, false);
          showFormError(form, error.message);
        }
      });
    },
  });
}
