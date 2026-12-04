/* AsisteMuni · componentes y acciones compartidas de las vistas */

import {
  api,
  state,
  escapeHtml,
  icon,
  avatar,
  personName,
  fmtDateShort,
  fmtTime,
  humanHours,
  badge,
  toast,
  openModal,
  openDrawer,
  formValues,
  setButtonLoading,
  showFormError,
  monthShort,
} from '../lib.js';

export const MOTIVOS = ['Salud', 'Universidad', 'Motivos familiares', 'Trámite personal', 'Otro'];

export const ESTADOS = [
  ['presente', 'Presente'],
  ['tarde', 'Tardanza'],
  ['falta', 'Falta'],
  ['justificado', 'Justificado'],
  ['permiso', 'Permiso'],
];

export const DAYS = [
  [1, 'Lun'],
  [2, 'Mar'],
  [3, 'Mié'],
  [4, 'Jue'],
  [5, 'Vie'],
  [6, 'Sáb'],
  [7, 'Dom'],
];

export function today() {
  return state.hoy || new Date().toISOString().slice(0, 10);
}

export function monthStartDate() {
  return `${today().slice(0, 7)}-01`;
}

export function firstName(user) {
  return (user?.nombres || '').split(/\s+/)[0] || '';
}

export function pageHead({ eyebrow = 'Sistema de asistencia', title, subtitle = '', actions = '' }) {
  return `<div class="page-head">
    <div>
      <span class="eyebrow">${escapeHtml(eyebrow)}</span>
      <h1>${title}</h1>
      ${subtitle ? `<p>${subtitle}</p>` : ''}
    </div>
    ${actions ? `<div class="page-actions">${actions}</div>` : ''}
  </div>`;
}

export function kpiCard({ label, value, iconName = 'grid', tone = '', foot = '' }) {
  return `<article class="card kpi ${tone}">
    <div class="kpi-top">
      <span class="kpi-label">${escapeHtml(label)}</span>
      <span class="kpi-icon">${icon(iconName)}</span>
    </div>
    <p class="kpi-value">${value}</p>
    ${foot ? `<p class="kpi-foot">${foot}</p>` : ''}
  </article>`;
}

export function personCell(person, meta = '') {
  const detail = meta || [person.dni, person.area_nombre].filter(Boolean).join(' · ');
  return `<div class="cell-person">
    ${avatar(person)}
    <div>
      <div class="name">${escapeHtml(personName(person))}</div>
      <div class="meta">${escapeHtml(detail)}</div>
    </div>
  </div>`;
}

export function areaTag(color, name) {
  return `<span class="flex items-center gap-8 nowrap">
    <span class="area-dot" style="background:${escapeHtml(color || '#0d5c4a')}"></span>
    <span>${escapeHtml(name || 'Sin área')}</span>
  </span>`;
}

export function attendanceBadge(estado) {
  if (estado === 'pendiente') return badge('sin-registro', 'Sin marcación');
  if (estado === 'descanso') return badge('descanso', 'Descanso');
  if (estado === 'fuera') return badge('fuera', 'Fuera de periodo');
  if (estado === 'futuro') return badge('futuro', 'Próximo');
  return badge(estado);
}

export function constanciaUrl(id, from, to) {
  return `/api/constancia/${id}?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;
}

/* ------------------------------------------------------------------ constancia */

export function openConstanciaModal({ userId, name = '', from = monthStartDate(), to = today() }) {
  openModal({
    title: 'Constancia de prácticas',
    subtitle: name ? `Periodo para ${name}` : 'Elige el periodo del documento',
    body: `<form id="constancia-form" class="form-grid">
      <div class="field">
        <label for="constancia-from">Desde</label>
        <input class="input" type="date" id="constancia-from" name="from" value="${escapeHtml(from)}" required>
      </div>
      <div class="field">
        <label for="constancia-to">Hasta</label>
        <input class="input" type="date" id="constancia-to" name="to" value="${escapeHtml(to)}" required>
      </div>
      <div class="span-2 notice">
        ${icon('info')}
        <span>La constancia incluye las horas acumuladas, los días asistidos y el detalle de marcaciones del periodo. Se abrirá lista para imprimir o guardar como PDF.</span>
      </div>
      <input type="hidden" name="userId" value="${escapeHtml(userId)}">
    </form>`,
    footer: `<button class="btn btn-secondary" type="button" data-close>Cancelar</button>
      <button class="btn btn-primary" type="button" id="constancia-go">${icon('printer')} Generar constancia</button>`,
    onMount(root, close) {
      root.querySelector('#constancia-go')?.addEventListener('click', () => {
        const form = root.querySelector('#constancia-form');
        if (!form.reportValidity()) return;
        const values = formValues(form);
        if (values.from > values.to) {
          showFormError(form, 'La fecha de inicio no puede ser mayor que la fecha final.');
          return;
        }
        window.open(constanciaUrl(values.userId, values.from, values.to), '_blank', 'noopener');
        close();
      });
    },
  });
}

/* ------------------------------------------------------------------ asistencia manual */

export function openManualModal(practitioners, { onSaved, defaultUserId } = {}) {
  if (!practitioners || !practitioners.length) {
    toast('No hay practicantes activos para registrar asistencia.', 'warn');
    return;
  }
  const selectedPerson = practitioners.find((person) => String(person.id) === String(defaultUserId));
  const selectedLabel = selectedPerson
    ? `${personName(selectedPerson)}${selectedPerson.dni ? ` · DNI ${selectedPerson.dni}` : ''}`
    : '';

  const modal = openModal({
    title: 'Registrar asistencia',
    subtitle: 'Registro manual para correcciones o marcaciones olvidadas.',
    size: 'modal-lg',
    body: `<form id="manual-form" class="form-grid">
      <div class="field span-2">
        <label for="manual-user">Practicante</label>
        <div class="practitioner-picker" id="manual-picker">
          <input class="input" id="manual-user-search" type="search" autocomplete="off"
            role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="manual-user-options"
            placeholder="Buscar por nombre o DNI" value="${escapeHtml(selectedLabel)}" required>
          <input type="hidden" id="manual-user" name="userId" value="${selectedPerson ? selectedPerson.id : ''}">
          <div class="practitioner-picker-options" id="manual-user-options" role="listbox" hidden></div>
        </div>
      </div>
      <div class="field">
        <label for="manual-date">Fecha</label>
        <input class="input" type="date" id="manual-date" name="fecha" value="${today()}" max="${today()}" required>
      </div>
      <div class="field">
        <label for="manual-state">Estado</label>
        <select class="select" id="manual-state" name="estado">
          <option value="">Calcular automáticamente</option>
          ${ESTADOS.map(([value, label]) => `<option value="${value}">${label}</option>`).join('')}
        </select>
      </div>
      <div class="field">
        <label for="manual-in">Hora de entrada</label>
        <input class="input" type="time" id="manual-in" name="entrada">
      </div>
      <div class="field">
        <label for="manual-out">Hora de salida</label>
        <input class="input" type="time" id="manual-out" name="salida">
      </div>
      <div class="field span-2">
        <label for="manual-notes">Notas <span class="muted small">(opcional)</span></label>
        <textarea class="textarea" id="manual-notes" name="notas" maxlength="300" placeholder="Motivo del registro manual, corrección aplicada, etc."></textarea>
      </div>
      <div class="span-2 notice">
        ${icon('info')}
        <span>Si dejas el estado vacío, el sistema lo calculará con el horario y la tolerancia del practicante. La salida debe ser mayor que la entrada.</span>
      </div>
    </form>`,
    footer: `<button class="btn btn-secondary" type="button" data-close>Cancelar</button>
      <button class="btn btn-primary" type="button" id="manual-save">${icon('check')} Guardar registro</button>`,
    onMount(root, close) {
      const picker = root.querySelector('#manual-picker');
      const search = root.querySelector('#manual-user-search');
      const selected = root.querySelector('#manual-user');
      const list = root.querySelector('#manual-user-options');
      const normalize = (value) => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
      const paintOptions = (searchTerm = search.value.trim()) => {
        const query = normalize(searchTerm);
        const matches = practitioners.filter((person) =>
          normalize(`${personName(person)} ${person.dni || ''} ${person.area_nombre || ''}`).includes(query),
        );
        list.innerHTML = matches.length
          ? matches.map((person) => `<button class="practitioner-picker-option" type="button" role="option" data-person-id="${person.id}">
              <strong>${escapeHtml(personName(person))}</strong>
              <span>${person.dni ? `DNI ${escapeHtml(person.dni)}` : 'Sin DNI'}${person.area_nombre ? ` · ${escapeHtml(person.area_nombre)}` : ''}</span>
            </button>`).join('')
          : '<div class="practitioner-picker-empty">No se encontraron practicantes.</div>';
        list.hidden = false;
        search.setAttribute('aria-expanded', 'true');
      };
      search.addEventListener('focus', () => paintOptions(selected.value ? '' : search.value.trim()));
      search.addEventListener('input', () => {
        selected.value = '';
        paintOptions();
      });
      picker.addEventListener('click', (event) => {
        const option = event.target.closest('[data-person-id]');
        if (!option) return;
        const person = practitioners.find((item) => String(item.id) === option.dataset.personId);
        if (!person) return;
        selected.value = person.id;
        search.value = `${personName(person)}${person.dni ? ` · DNI ${person.dni}` : ''}`;
        list.hidden = true;
        search.setAttribute('aria-expanded', 'false');
      });
      search.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') {
          list.hidden = true;
          search.setAttribute('aria-expanded', 'false');
        }
      });
      root.addEventListener('click', (event) => {
        if (!picker.contains(event.target)) {
          list.hidden = true;
          search.setAttribute('aria-expanded', 'false');
        }
      });

      root.querySelector('#manual-save')?.addEventListener('click', async () => {
        const form = root.querySelector('#manual-form');
        if (!selected.value) {
          showFormError(form, 'Busca y selecciona un practicante por nombre o DNI.');
          search.focus();
          return;
        }
        if (!form.reportValidity()) return;
        const values = formValues(form);
        if (values.entrada && values.salida && values.salida <= values.entrada) {
          showFormError(form, 'La hora de salida debe ser mayor que la hora de entrada.');
          return;
        }
        const button = root.querySelector('#manual-save');
        setButtonLoading(button, true);
        try {
          const payload = {
            userId: values.userId,
            fecha: values.fecha,
            entrada: values.entrada || '',
            salida: values.salida || '',
            notas: values.notas || '',
          };
          if (values.estado) payload.estado = values.estado;
          await api('/api/attendance/manual', { method: 'POST', body: payload });
          close();
          toast('Registro de asistencia guardado.', 'success');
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

export function openEditAttendanceModal(record, { onSaved } = {}) {
  const modal = openModal({
    title: 'Editar registro de asistencia',
    subtitle: `${personName(record)} · ${fmtDateShort(record.fecha)}`,
    size: 'modal-lg',
    body: `<form id="edit-att-form" class="form-grid">
      <div class="field">
        <label for="edit-att-date">Fecha</label>
        <input class="input" type="date" id="edit-att-date" value="${escapeHtml(record.fecha)}" disabled>
      </div>
      <div class="field">
        <label for="edit-att-state">Estado</label>
        <select class="select" id="edit-att-state" name="estado">
          ${ESTADOS.map(
            ([value, label]) =>
              `<option value="${value}" ${record.estado === value ? 'selected' : ''}>${label}</option>`,
          ).join('')}
        </select>
      </div>
      <div class="field">
        <label for="edit-att-in">Hora de entrada</label>
        <input class="input" type="time" id="edit-att-in" name="entrada" value="${escapeHtml(record.entrada || '')}">
      </div>
      <div class="field">
        <label for="edit-att-out">Hora de salida</label>
        <input class="input" type="time" id="edit-att-out" name="salida" value="${escapeHtml(record.salida || '')}">
      </div>
      <div class="field span-2">
        <label for="edit-att-notes">Notas</label>
        <textarea class="textarea" id="edit-att-notes" name="notas" maxlength="300">${escapeHtml(record.notas || '')}</textarea>
      </div>
    </form>`,
    footer: `<button class="btn btn-secondary" type="button" data-close>Cancelar</button>
      <button class="btn btn-primary" type="button" id="edit-att-save">${icon('check')} Guardar cambios</button>`,
    onMount(root, close) {
      root.querySelector('#edit-att-save')?.addEventListener('click', async () => {
        const form = root.querySelector('#edit-att-form');
        const values = formValues(form);
        if (values.entrada && values.salida && values.salida <= values.entrada) {
          showFormError(form, 'La hora de salida debe ser mayor que la hora de entrada.');
          return;
        }
        const button = root.querySelector('#edit-att-save');
        setButtonLoading(button, true);
        try {
          await api(`/api/attendance/${record.id}`, {
            method: 'PATCH',
            body: {
              entrada: values.entrada || '',
              salida: values.salida || '',
              estado: values.estado,
              notas: values.notas || '',
            },
          });
          close();
          toast('Registro actualizado.', 'success');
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

/* ------------------------------------------------------------------ justificaciones */

export function openJustificationModal({ onSaved } = {}) {
  const modal = openModal({
    title: 'Nueva justificación',
    subtitle: 'Cuéntanos qué ocurrió en la fecha que deseas regularizar.',
    size: 'modal-lg',
    body: `<form id="just-form" class="form-grid">
      <div class="field">
        <label for="just-date">Fecha</label>
        <input class="input" type="date" id="just-date" name="fecha" value="${today()}" max="${today()}" required>
      </div>
      <div class="field">
        <label for="just-reason">Motivo</label>
        <select class="select" id="just-reason" name="motivo" required>
          <option value="">Selecciona un motivo</option>
          ${MOTIVOS.map((motivo) => `<option value="${escapeHtml(motivo)}">${escapeHtml(motivo)}</option>`).join('')}
        </select>
      </div>
      <div class="field span-2">
        <label for="just-detail">Detalle</label>
        <textarea class="textarea" id="just-detail" name="detalle" minlength="5" maxlength="500" required placeholder="Explica brevemente la situación. Recursos Humanos revisará tu solicitud."></textarea>
        <span class="hint">Mínimo 5 caracteres. Puedes adjuntar la documentación física en Recursos Humanos.</span>
      </div>
      <div class="span-2 notice">
        ${icon('info')}
        <span>Puedes enviar la justificación desde cualquier lugar; no requiere GPS. La solicitud quedará pendiente hasta que Recursos Humanos la revise. Si se aprueba, el día se regulariza automáticamente.</span>
      </div>
    </form>`,
    footer: `<button class="btn btn-secondary" type="button" data-close>Cancelar</button>
      <button class="btn btn-primary" type="button" id="just-save">${icon('file-check')} Enviar solicitud</button>`,
    onMount(root, close) {
      root.querySelector('#just-save')?.addEventListener('click', async () => {
        const form = root.querySelector('#just-form');
        if (!form.reportValidity()) return;
        const values = formValues(form);
        const button = root.querySelector('#just-save');
        setButtonLoading(button, true);
        try {
          await api('/api/justificaciones', { method: 'POST', body: values });
          close();
          toast('Solicitud enviada. Recursos Humanos la revisará.', 'success');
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

export async function reviewJustification(id, estado, respuesta, { button, onDone } = {}) {
  setButtonLoading(button, true);
  try {
    const body = { estado };
    if (respuesta) body.respuesta = respuesta;
    await api(`/api/justificaciones/${id}`, { method: 'PATCH', body });
    toast(
      estado === 'aprobado' ? 'Justificación aprobada y asistencia regularizada.' : 'Justificación rechazada.',
      'success',
    );
    onDone?.();
  } catch (error) {
    toast(error.message, 'error');
    setButtonLoading(button, false);
  }
}

export function openRejectModal(item, { onDone } = {}) {
  const modal = openModal({
    title: 'Rechazar justificación',
    subtitle: `${personName(item)} · ${fmtDateShort(item.fecha)}`,
    body: `<form id="reject-form">
      <div class="field">
        <label for="reject-response">Motivo del rechazo</label>
        <textarea class="textarea" id="reject-response" name="respuesta" minlength="3" maxlength="300" required placeholder="Explica al practicante por qué no procede la justificación."></textarea>
        <span class="hint">El practicante podrá ver esta respuesta.</span>
      </div>
    </form>`,
    footer: `<button class="btn btn-secondary" type="button" data-close>Cancelar</button>
      <button class="btn btn-danger" type="button" id="reject-save">${icon('x-circle')} Rechazar</button>`,
    onMount(root, close) {
      root.querySelector('#reject-save')?.addEventListener('click', async () => {
        const form = root.querySelector('#reject-form');
        if (!form.reportValidity()) return;
        const values = formValues(form);
        const button = root.querySelector('#reject-save');
        setButtonLoading(button, true);
        try {
          await api(`/api/justificaciones/${item.id}`, {
            method: 'PATCH',
            body: { estado: 'rechazado', respuesta: values.respuesta },
          });
          close();
          toast('Justificación rechazada.', 'success');
          onDone?.();
        } catch (error) {
          setButtonLoading(button, false);
          showFormError(form, error.message);
        }
      });
    },
  });
  return modal;
}

/* ------------------------------------------------------------------ ficha del practicante */

export async function openPractitionerDrawer(id, { onEdit } = {}) {
  const drawer = openDrawer({
    title: 'Informe e historial del practicante',
    body: `<div class="loading-view" style="padding:8px">
      <div class="skeleton" style="height:86px"></div>
      <div class="skeleton" style="height:120px"></div>
      <div class="skeleton" style="height:200px"></div>
    </div>`,
  });
  let data;
  try {
    data = await api(`/api/practicantes/${id}`);
  } catch (error) {
    toast(error.message, 'error');
    drawer.close();
    return;
  }
  if (!drawer.root || !drawer.root.isConnected) return;
  const person = data.practicante;
  const mes = data.mes;
  const historial = data.historial || mes;
  const body = drawer.root.querySelector('.drawer-body');
  const canEdit = ['admin', 'supervisor'].includes(state.user?.rol) && onEdit;
  const canIssueCertificate = ['admin', 'supervisor'].includes(state.user?.rol);

  const attendanceRows = (data.asistencia || [])
    .map(
      (row) => `<div class="timeline-item">
        <span class="t-date">${escapeHtml(fmtDateShort(row.fecha))}</span>
        <span class="t-times">${escapeHtml(fmtTime(row.entrada))} — ${escapeHtml(fmtTime(row.salida))}${row.horas ? ` · ${Number(row.horas).toFixed(2)} h` : ''}</span>
        ${badge(row.estado)}
      </div>`,
    )
    .join('');

  const justRows = (data.justificaciones || [])
    .slice(0, 4)
    .map(
      (row) => `<div class="timeline-item" style="grid-template-columns:64px 1fr auto">
        <span class="t-date">${escapeHtml(fmtDateShort(row.fecha))}</span>
        <span>${escapeHtml(row.motivo)}</span>
        ${badge(row.estado)}
      </div>`,
    )
    .join('');

  body.innerHTML = `
    <div class="drawer-profile">
      ${avatar(person, 'lg')}
      <div>
        <h2>${escapeHtml(personName(person))}</h2>
        <p>${escapeHtml(person.area_nombre || 'Sin área')} · ${escapeHtml(person.carrera || 'Practicante')}</p>
        <div class="profile-tags">
          ${badge(person.estado)}
          <span class="badge no-dot">${escapeHtml(person.dni)}</span>
        </div>
      </div>
    </div>

    <div class="drawer-section">
      <h3>Resumen histórico</h3>
      <div class="stat-grid-2">
        <div class="stat-box"><strong>${historial.horas.toFixed(1)} h</strong><span>Horas registradas</span></div>
        <div class="stat-box"><strong>${historial.diasAsistidos}</strong><span>Días asistidos</span></div>
        <div class="stat-box"><strong>${historial.tardanzas}</strong><span>Tardanzas</span></div>
        <div class="stat-box"><strong>${historial.faltas}</strong><span>Faltas</span></div>
        <div class="stat-box"><strong>${historial.justificados}</strong><span>Justificados</span></div>
        <div class="stat-box"><strong>${historial.cumplimiento}%</strong><span>Cumplimiento</span></div>
      </div>
      <p class="small muted" style="margin-top:8px">Periodo: ${escapeHtml(fmtDateShort(historial.desde))} — ${escapeHtml(fmtDateShort(historial.hasta))}</p>
    </div>

    <div class="drawer-section">
      <h3>Datos del practicante</h3>
      <div class="detail-list">
        <div class="detail-row"><span>Correo</span><span>${escapeHtml(person.email)}</span></div>
        <div class="detail-row"><span>Universidad</span><span>${escapeHtml(person.universidad || '—')}</span></div>
        <div class="detail-row"><span>Carrera</span><span>${escapeHtml(person.carrera || '—')}</span></div>
        <div class="detail-row"><span>Horario</span><span>${escapeHtml(person.horario_nombre || 'Sin horario')} · ${escapeHtml(
          person.hora_entrada || '—',
        )} a ${escapeHtml(person.hora_salida || '—')}</span></div>
        <div class="detail-row"><span>Periodo</span><span>${escapeHtml(
          fmtDateShort(person.fecha_inicio),
        )} — ${escapeHtml(person.fecha_fin ? fmtDateShort(person.fecha_fin) : 'sin fecha fin')}</span></div>
        <div class="detail-row"><span>Cumplimiento</span><span>${mes.cumplimiento}%</span></div>
      </div>
    </div>

    <div class="drawer-section">
      <h3>Historial de asistencia (${data.asistencia?.length || 0})</h3>
      <div class="timeline">${attendanceRows || '<p class="small muted">Sin registros de asistencia.</p>'}</div>
    </div>

    <div class="drawer-section">
      <h3>Justificaciones recientes</h3>
      <div class="timeline">${justRows || '<p class="small muted">Sin justificaciones registradas.</p>'}</div>
    </div>

    <div class="flex gap-8" style="margin-top:20px;flex-wrap:wrap">
      ${canIssueCertificate ? `<button class="btn btn-soft btn-sm" type="button" id="drawer-constancia">${icon('printer')} Constancia del periodo</button>` : ''}
      ${canEdit ? `<button class="btn btn-secondary btn-sm" type="button" id="drawer-edit">${icon('edit')} Editar datos</button>` : ''}
    </div>`;

  body.querySelector('#drawer-constancia')?.addEventListener('click', () => {
    const from = person.fecha_inicio || historial.desde || monthStartDate();
    const to = person.fecha_fin || today();
    window.open(constanciaUrl(person.id, from, to), '_blank', 'noopener');
  });
  body.querySelector('#drawer-edit')?.addEventListener('click', () => {
    drawer.close();
    onEdit(person);
  });
}
