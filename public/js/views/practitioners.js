/* AsisteMuni · practicantes */

import {
  api,
  qs,
  state,
  escapeHtml,
  icon,
  personName,
  fmtDateShort,
  fmtTime,
  badge,
  daysLabel,
  toast,
  setButtonLoading,
  showFormError,
  loadingView,
  emptyState,
  debounce,
  progress,
  openModal,
  formValues,
  confirmDialog,
} from '../lib.js';
import {
  today,
  pageHead,
  personCell,
  areaTag,
  attendanceBadge,
  openPractitionerDrawer,
  DAYS,
} from './shared.js';

export async function renderPracticantes(root, ctx) {
  if (state.user.rol === 'practicante') {
    ctx.navigate('#/panel');
    return;
  }
  const canManage = ['admin', 'supervisor'].includes(state.user.rol);
  root.innerHTML = loadingView();

  const [meta, schedulesData] = await Promise.all([api('/api/practicantes'), api('/api/horarios')]);
  if (!root.isConnected) return;

  const areas = meta.areas || [];
  let catalogos = meta.catalogos || { universidades: [], carreras: [] };
  const horarios = schedulesData.horarios || [];
  const filters = { q: '', areaId: '', estado: '' };
  let rows = meta.rows || [];

  root.innerHTML = `
    ${pageHead({
      eyebrow: 'Gestión de personas',
      title: 'Practicantes',
      subtitle: 'Datos, horarios y avance mensual de los estudiantes del programa.',
      actions: `<button class="btn btn-secondary btn-sm" type="button" id="prac-refresh">${icon(
        'refresh',
      )} Actualizar</button>
        ${
          canManage
            ? `<button class="btn btn-primary btn-sm" type="button" id="prac-new">${icon(
                'plus',
              )} Nuevo practicante</button>`
            : ''
        }`,
    })}

    <div class="card toolbar">
      <div class="field search">
        <label for="prac-search">Buscar</label>
        <input class="input" type="search" id="prac-search" placeholder="Nombre, DNI o correo">
      </div>
      <div class="field">
        <label for="prac-area">Área</label>
        <select class="select" id="prac-area">
          <option value="">Todas las áreas</option>
          ${areas.map((area) => `<option value="${area.id}">${escapeHtml(area.nombre)}</option>`).join('')}
        </select>
      </div>
      <div class="field narrow">
        <label for="prac-state">Estado</label>
        <select class="select" id="prac-state">
          <option value="">Todos</option>
          <option value="activo">Activos</option>
          <option value="inactivo">Inactivos</option>
        </select>
      </div>
      <div class="toolbar-actions">
        <span class="small muted" id="prac-count" style="white-space:nowrap"></span>
      </div>
    </div>

    <div class="stat-chips">
      <div class="stat-chip">${icon('users')} En lista <strong data-prac-stat="total">0</strong></div>
      <div class="stat-chip">${icon('check-circle')} Activos <strong data-prac-stat="activos">0</strong></div>
      <div class="stat-chip">${icon('user')} Inactivos <strong data-prac-stat="inactivos">0</strong></div>
      <div class="stat-chip">${icon('building')} Áreas <strong>${areas.length}</strong></div>
    </div>

    <section class="card table-card">
      <div class="card-head">
        <div>
          <h2 class="card-title">Listado del programa</h2>
          <p class="card-sub">Haz clic en la ficha para ver el detalle de asistencia.</p>
        </div>
      </div>
      <div class="table-wrap" id="prac-table">
        <div class="skeleton" style="height:260px;margin:14px"></div>
      </div>
    </section>`;

  const tableWrap = root.querySelector('#prac-table');
  const countEl = root.querySelector('#prac-count');
  const searchInput = root.querySelector('#prac-search');
  const areaInput = root.querySelector('#prac-area');
  const stateInput = root.querySelector('#prac-state');

  function renderRows(list) {
    rows = list;
    const active = rows.filter((row) => row.estado === 'activo').length;
    const total = rows.length;
    const set = (name, value) => {
      const node = root.querySelector(`[data-prac-stat="${name}"]`);
      if (node) node.textContent = value;
    };
    set('total', total);
    set('activos', active);
    set('inactivos', total - active);
    countEl.textContent = `${total} persona(s)`;
    if (!rows.length) {
      tableWrap.innerHTML = emptyState(
        'users',
        'Sin practicantes',
        'No hay resultados para los filtros seleccionados. Prueba con otros criterios.',
      );
      return;
    }

    const body = rows
      .map((row) => {
        const hoy = row.hoy || {};
        const todayTimes = hoy.entrada
          ? `<div class="small muted hour-cell" style="margin-top:2px">${escapeHtml(
              fmtTime(hoy.entrada),
            )} ${hoy.salida ? `— ${escapeHtml(fmtTime(hoy.salida))}` : '· en curso'}</div>`
          : '';
        const actions = `<div class="row-actions">
          <button class="icon-btn" type="button" data-view="${row.id}" aria-label="Ver ficha">${icon('user')}</button>
          ${
            canManage
              ? `<button class="icon-btn" type="button" data-edit="${row.id}" aria-label="Editar practicante">${icon(
                  'edit',
                )}</button>
                <button class="icon-btn danger" type="button" data-delete="${row.id}" aria-label="Eliminar practicante">${icon(
                  'trash',
                )}</button>`
              : ''
          }
        </div>`;
        return `<tr data-view="${row.id}" class="row-link" title="Ver informe e historial de asistencia">
          <td>${personCell(row, [row.codigo_practicante, row.dni, row.area_nombre].filter(Boolean).join(' · '))}</td>
          <td data-label="Área"><div class="cell-value">${areaTag(row.area_color, row.area_nombre)}</div></td>
          <td class="col-schedule" data-label="Horario">
            <div class="small strong">${escapeHtml(row.horario_nombre || 'Sin horario')}</div>
            <div class="small muted">${escapeHtml(daysLabel(row.dias))} · ${escapeHtml(
              row.hora_entrada || '—',
            )} a ${escapeHtml(row.hora_salida || '—')}</div>
          </td>
          <td class="small nowrap col-period" data-label="Periodo">${escapeHtml(fmtDateShort(row.fecha_inicio))}<br><span class="muted">${escapeHtml(
            row.fecha_fin ? fmtDateShort(row.fecha_fin) : 'sin fecha fin',
          )}</span></td>
          <td data-label="Hoy"><div class="cell-value">${attendanceBadge(hoy.estado)}${todayTimes}</div></td>
          <td data-label="Mes"><div class="cell-value">
            <div class="small strong tabular">${(row.mes?.horas ?? 0).toFixed(1)} h</div>
            <div class="compliance">${progress(row.mes?.cumplimiento || 0)}<span>${row.mes?.cumplimiento || 0}%</span></div>
          </div></td>
          <td data-label="Estado"><div class="cell-value">${badge(row.estado)}</div></td>
          <td class="cell-actions">${actions}</td>
        </tr>`;
      })
      .join('');

    tableWrap.innerHTML = `<table class="table responsive-table">
      <thead><tr><th>Practicante</th><th>Área</th><th class="col-schedule">Horario</th><th class="col-period">Periodo</th><th>Hoy</th><th>Mes</th><th>Estado</th><th></th></tr></thead>
      <tbody>${body}</tbody>
    </table>`;
  }

  async function load(silent = false) {
    if (!silent) tableWrap.innerHTML = '<div class="skeleton" style="height:220px;margin:14px"></div>';
    try {
      const data = await api(
        `/api/practicantes${qs({ q: filters.q, areaId: filters.areaId, estado: filters.estado })}`,
      );
      if (!root.isConnected) return;
      catalogos = data.catalogos || catalogos;
      renderRows(data.rows || []);
    } catch (error) {
      if (!root.isConnected) return;
      if (!silent) {
        tableWrap.innerHTML = `<div class="notice warn" style="margin:14px">${icon('alert')}<span>${escapeHtml(
          error.message,
        )}</span></div>`;
      }
    }
  }

  const openForm = (person = null) => {
    openPractitionerModal(person, {
      areas,
      horarios,
      catalogos,
      onSaved: load,
    });
  };

  const findRow = (id) => rows.find((row) => Number(row.id) === Number(id));

  root.querySelector('#prac-new')?.addEventListener('click', () => openForm());
  root.querySelector('#prac-refresh')?.addEventListener('click', () => load());

  searchInput.addEventListener(
    'input',
    debounce(() => {
      filters.q = searchInput.value.trim();
      load();
    }, 320),
  );
  areaInput.addEventListener('change', () => {
    filters.areaId = areaInput.value;
    load();
  });
  stateInput.addEventListener('change', () => {
    filters.estado = stateInput.value;
    load();
  });

  tableWrap.addEventListener('click', (event) => {
    const remove = event.target.closest('[data-delete]');
    if (remove) {
      const person = findRow(Number(remove.dataset.delete));
      if (!person) return;
      confirmDialog({
        title: '¿Eliminar practicante?',
        message: `Se eliminará la cuenta de ${person.nombres} ${person.apellidos}, junto con sus registros de asistencia y justificaciones. Esta acción no se puede deshacer.`,
        confirmText: 'Eliminar practicante',
        danger: true,
      }).then(async (confirmed) => {
        if (!confirmed) return;
        setButtonLoading(remove, true);
        try {
          await api(`/api/practicantes/${person.id}`, { method: 'DELETE' });
          toast('Practicante eliminado.', 'success');
          await load();
        } catch (error) {
          setButtonLoading(remove, false);
          toast(error.message, 'error');
        }
      });
      return;
    }
    const edit = event.target.closest('[data-edit]');
    if (edit) {
      const person = findRow(Number(edit.dataset.edit));
      if (person) openForm(person);
      return;
    }
    const view = event.target.closest('[data-view]');
    if (view) {
      openPractitionerDrawer(Number(view.dataset.view), {
        onEdit: (person) => openForm(person),
      });
      return;
    }
  });

  renderRows(rows);
  const syncTimer = setInterval(() => {
    if (document.visibilityState === 'visible' && !document.querySelector('.modal-backdrop, .drawer')) {
      load(true);
    }
  }, 20000);
  return () => clearInterval(syncTimer);
}

/* ------------------------------------------------------------------ formulario */

function bindSearchCatalogField(root, id, items, rawCurrent = '') {
  const options = [...new Set([...items, ...(rawCurrent ? [rawCurrent] : [])])];
  const picker = root.querySelector(`#${id}-picker`);
  const search = root.querySelector(`#${id}-search`);
  const table = root.querySelector(`#${id}-table`);
  const hidden = root.querySelector(`#${id}`);
  const display = root.querySelector(`#${id}-display`);
  const normalize = (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es');
  const paint = () => {
    const query = normalize(search.value.trim());
    const filtered = options.map((name, index) => ({ name, index }))
      .filter(({ name }) => normalize(name).includes(query));
    table.innerHTML = filtered.length
      ? `<table class="table responsive-table"><thead><tr><th>Elegir</th><th>Opción</th></tr></thead><tbody>
          ${filtered.map(({ name, index }) => `<tr>
            <td><input type="radio" name="${id}-choice" value="${index}" aria-label="Seleccionar ${escapeHtml(name)}" ${name === hidden.value ? 'checked' : ''}></td>
            <td>${escapeHtml(name)}</td>
          </tr>`).join('')}
        </tbody></table>`
      : '<div class="empty"><h3>No se encontraron opciones</h3><p>Prueba con otro nombre.</p></div>';
  };
  root.querySelector(`#${id}-open`)?.addEventListener('click', () => {
    picker.hidden = !picker.hidden;
    if (!picker.hidden) {
      search.value = '';
      paint();
      search.focus();
    }
  });
  search?.addEventListener('input', paint);
  table?.addEventListener('change', (event) => {
    const choice = event.target.closest(`[name="${id}-choice"]`);
    if (!choice) return;
    const selected = options[Number(choice.value)];
    if (!selected) return;
    hidden.value = selected;
    display.textContent = selected;
    picker.hidden = true;
  });
}

function openPractitionerModal(person, { areas, horarios, catalogos, onSaved }) {
  const isEdit = Boolean(person);
  if (!horarios.length) {
    toast('Primero crea un horario en Configuración para registrar practicantes.', 'warn');
    return;
  }
  const value = (key, fallback = '') => escapeHtml(person?.[key] ?? fallback);
  const renderCatalogField = (id, label, name, items, rawCurrent = '') => {
    const current = String(rawCurrent || '');
    if (id === 'pf-career' || id === 'pf-university') {
      const typeLabel = id === 'pf-career' ? 'carrera' : 'universidad o instituto';
      return `<div class="field">
        <label for="${id}-open">${label}</label>
        <button class="input" style="text-align:left;cursor:pointer;display:flex;align-items:center;justify-content:space-between;gap:12px" id="${id}-open" type="button" aria-haspopup="dialog">
          <span id="${id}-display">${current ? escapeHtml(current) : `Haz clic para buscar ${typeLabel}`}</span>${icon('search')}
        </button>
        <input type="hidden" id="${id}" name="${name}" value="${escapeHtml(current)}">
        <div id="${id}-picker" hidden style="margin-top:10px">
          <input class="input" id="${id}-search" type="search" placeholder="Buscar ${typeLabel}" autocomplete="off" aria-label="Buscar ${typeLabel}">
          <div class="table-wrap" id="${id}-table" style="max-height:260px;overflow:auto;margin-top:8px"></div>
        </div>
        <span class="hint">Haz clic para abrir la tabla y buscar una opción.</span>
      </div>`;
    }
    const selectedIndex = items.indexOf(current);
    const selectedValue = selectedIndex >= 0 ? `catalog:${selectedIndex}` : current ? 'other' : '';
    return `<div class="field">
      <label for="${id}-select">${label}</label>
      <select class="select" id="${id}-select">
        <option value="" ${selectedValue === '' ? 'selected' : ''}>Selecciona ${label.toLowerCase()}</option>
        ${items.map((item, index) => `<option value="catalog:${index}" ${selectedValue === `catalog:${index}` ? 'selected' : ''}>${escapeHtml(item)}</option>`).join('')}
        <option value="other" ${selectedValue === 'other' ? 'selected' : ''}>Otra opción…</option>
      </select>
      <input type="hidden" id="${id}" name="${name}" value="${escapeHtml(current)}">
      <input class="input" id="${id}-other" maxlength="120" value="${selectedValue === 'other' ? escapeHtml(current) : ''}" placeholder="Escribe otra opción" aria-label="Escribe otra ${label.toLowerCase()}" ${selectedValue === 'other' ? '' : 'hidden'}>
      <span class="hint">Incluye opciones de Perú y datos ya registrados. Si no aparece, elige “Otra opción”.</span>
    </div>`;
  };
  const defaultSchedule = horarios.find((schedule) => String(schedule.id) === String(person?.schedule_id)) || horarios[0];
  const selectedDays = person?.dias?.length ? person.dias : defaultSchedule?.dias || [1, 2, 3, 4, 5];

  const modal = openModal({
    title: isEdit ? 'Editar practicante' : 'Nuevo practicante',
    subtitle: isEdit
      ? 'Actualiza los datos, el horario o el estado del practicante.'
      : 'Completa los datos para generar el acceso al sistema.',
    size: 'modal-lg',
    body: `<form id="prac-form" class="form-grid">
      <div class="field">
        <label for="pf-nombres">Nombres</label>
        <input class="input" id="pf-nombres" name="nombres" value="${value('nombres')}" maxlength="80" required>
      </div>
      <div class="field">
        <label for="pf-apellidos">Apellidos</label>
        <input class="input" id="pf-apellidos" name="apellidos" value="${value('apellidos')}" maxlength="80" required>
      </div>
      <div class="field">
        <label for="pf-dni">DNI</label>
        <input class="input" id="pf-dni" name="dni" value="${value('dni')}" inputmode="numeric" pattern="\\d{8}"
          minlength="8" maxlength="8" placeholder="8 dígitos" required>
      </div>
      <div class="field">
        <label for="pf-email">Correo electrónico</label>
        <input class="input" type="email" id="pf-email" name="email" value="${value('email')}" maxlength="160" required>
      </div>
      <div class="field span-2">
        <label for="pf-password">${isEdit ? 'Nueva contraseña (opcional)' : 'Contraseña inicial'}</label>
        <input class="input" type="password" id="pf-password" name="password" minlength="8" maxlength="72"
          autocomplete="new-password" ${isEdit ? '' : 'required'} placeholder="${
            isEdit ? 'Déjala vacía para conservar la actual' : 'Mínimo 8 caracteres'
          }">
        <span class="hint">${
          isEdit
            ? 'Solo se actualizará si escribes una nueva contraseña.'
            : 'Comparte esta contraseña con el practicante; podrá cambiarla desde su perfil.'
        }</span>
      </div>
      <div class="field">
        <label for="pf-area">Área</label>
        <select class="select" id="pf-area" name="area_id" required>
          <option value="">Selecciona un área</option>
          ${areas
            .map(
              (area) =>
                `<option value="${area.id}" ${
                  String(person?.area_id) === String(area.id) ? 'selected' : ''
                }>${escapeHtml(area.nombre)}</option>`,
            )
            .join('')}
        </select>
      </div>
      <div class="field">
        <label for="pf-schedule">Horario</label>
        <select class="select" id="pf-schedule" name="schedule_id" required>
          <option value="">Selecciona un horario</option>
          ${horarios
            .map(
              (horario) =>
                `<option value="${horario.id}" ${
                  String(person?.schedule_id) === String(horario.id) ? 'selected' : ''
                }>${escapeHtml(horario.nombre)} · ${escapeHtml(horario.hora_entrada)} a ${escapeHtml(
                  horario.hora_salida,
                )}</option>`,
            )
            .join('')}
        </select>
      </div>
      <div class="field span-2">
        <span class="field-label">Días que asistirá a la municipalidad</span>
        <div class="flex gap-8" id="pf-days" style="flex-wrap:wrap">
          ${DAYS.map(([day, label]) => `<label class="check" style="padding:8px 11px;border:1px solid var(--line);border-radius:8px">
            <input type="checkbox" name="dias" value="${day}" ${selectedDays.includes(day) ? 'checked' : ''}> ${label}
          </label>`).join('')}
        </div>
        <span class="hint">Puedes ajustar los días sin cambiar el horario compartido.</span>
      </div>
      <div class="field">
        <label for="pf-phone">Teléfono</label>
        <input class="input" id="pf-phone" name="telefono" value="${value('telefono')}" maxlength="30" placeholder="Opcional">
      </div>
      ${renderCatalogField('pf-university', 'Universidad / instituto', 'universidad', catalogos?.universidades || [], person?.universidad)}
      ${renderCatalogField('pf-career', 'Carrera', 'carrera', catalogos?.carreras || [], person?.carrera)}
      <div class="field">
        <label for="pf-state">Estado</label>
        <select class="select" id="pf-state" name="estado">
          <option value="activo" ${!person || person.estado === 'activo' ? 'selected' : ''}>Activo</option>
          <option value="inactivo" ${person?.estado === 'inactivo' ? 'selected' : ''}>Inactivo</option>
        </select>
      </div>
      <div class="field">
        <label for="pf-start">Inicio de prácticas</label>
        <input class="input" type="date" id="pf-start" name="fecha_inicio" value="${value('fecha_inicio', today())}" required>
      </div>
      <div class="field">
        <label for="pf-end">Fin de prácticas</label>
        <input class="input" type="date" id="pf-end" name="fecha_fin" value="${value('fecha_fin')}">
        <span class="hint">Déjalo vacío si el periodo sigue vigente.</span>
      </div>
    </form>`,
    footer: `<button class="btn btn-secondary" type="button" data-close>Cancelar</button>
      <button class="btn btn-primary" type="button" id="pf-save">${icon('check')} ${
        isEdit ? 'Guardar cambios' : 'Crear practicante'
      }</button>`,
    onMount(root, close) {
      const bindCatalogField = (id, items) => {
        const select = root.querySelector(`#${id}-select`);
        const other = root.querySelector(`#${id}-other`);
        const hidden = root.querySelector(`#${id}`);
        const sync = () => {
          const choice = select.value;
          other.hidden = choice !== 'other';
          hidden.value = choice === 'other'
            ? other.value
            : choice.startsWith('catalog:')
              ? items[Number(choice.slice('catalog:'.length))] || ''
              : '';
        };
        select.addEventListener('change', sync);
        other.addEventListener('input', () => { hidden.value = other.value; });
        sync();
      };
      bindSearchCatalogField(root, 'pf-university', catalogos?.universidades || [], person?.universidad || '');
      bindSearchCatalogField(root, 'pf-career', catalogos?.carreras || [], person?.carrera || '');
      root.querySelector('#pf-schedule')?.addEventListener('change', (event) => {
        const schedule = horarios.find((item) => String(item.id) === event.target.value);
        if (!schedule) return;
        root.querySelectorAll('#pf-days input[name="dias"]').forEach((checkbox) => {
          checkbox.checked = schedule.dias.includes(Number(checkbox.value));
        });
      });
      root.querySelector('#pf-save')?.addEventListener('click', async () => {
        const form = root.querySelector('#prac-form');
        if (!form.reportValidity()) return;
        const values = formValues(form);
        const dias = [...form.querySelectorAll('input[name="dias"]:checked')].map((input) => Number(input.value));
        if (!dias.length) {
          showFormError(form, 'Selecciona al menos un día de asistencia.');
          return;
        }
        if (values.fecha_fin && values.fecha_fin < values.fecha_inicio) {
          showFormError(form, 'La fecha de fin no puede ser anterior a la fecha de inicio.');
          return;
        }
        const button = root.querySelector('#pf-save');
        setButtonLoading(button, true);
        try {
          const payload = {
            nombres: values.nombres,
            apellidos: values.apellidos,
            dni: values.dni,
            email: values.email,
            area_id: values.area_id,
            schedule_id: values.schedule_id,
            dias,
            telefono: values.telefono || '',
            universidad: values.universidad || '',
            carrera: values.carrera || '',
            fecha_inicio: values.fecha_inicio,
            fecha_fin: values.fecha_fin || '',
            estado: values.estado,
          };
          if (values.password) payload.password = values.password;
          if (isEdit) {
            await api(`/api/practicantes/${person.id}`, { method: 'PATCH', body: payload });
          } else {
            await api('/api/practicantes', { method: 'POST', body: payload });
          }
          close();
          toast(isEdit ? 'Practicante actualizado.' : 'Practicante registrado.', 'success');
          onSaved?.();
        } catch (error) {
          setButtonLoading(button, false);
          showFormError(form, error.message);
        }
      });
    },
  });
  return modal;
}
