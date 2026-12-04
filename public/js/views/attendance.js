/* AsisteMuni · registro de asistencia */

import {
  api,
  qs,
  state,
  escapeHtml,
  icon,
  fmtDateShort,
  fmtTime,
  toast,
  confirmDialog,
  downloadFile,
  setButtonLoading,
  loadingView,
  debounce,
  emptyState,
} from '../lib.js';
import {
  today,
  monthStartDate,
  pageHead,
  personCell,
  areaTag,
  attendanceBadge,
  openManualModal,
  openEditAttendanceModal,
  openPractitionerDrawer,
} from './shared.js';

const ORIGEN_LABEL = {
  app: 'App',
  manual: 'Manual',
  demo: 'Demo',
  automatico: 'Automático',
  justificacion: 'Justificación',
};

export async function renderAsistencia(root, ctx) {
  const isManager = state.user.rol !== 'practicante';
  const isAdmin = state.user.rol === 'admin';

  root.innerHTML = loadingView();
  let practitioners = [];
  let areas = [];

  if (isManager) {
    try {
      const meta = await api('/api/practicantes');
      if (!root.isConnected) return;
      practitioners = meta.rows || [];
      areas = meta.areas || [];
    } catch (error) {
      if (!root.isConnected) return;
      toast(error.message, 'error');
    }
  }
  if (!root.isConnected) return;

  const filters = {
    from: monthStartDate(),
    to: today(),
    estado: '',
    areaId: '',
    userId: '',
    q: '',
  };
  let records = [];
  const recordById = new Map();

  const areaOptions = areas
    .map((area) => `<option value="${area.id}">${escapeHtml(area.nombre)}</option>`)
    .join('');

  root.innerHTML = `
    ${pageHead({
      eyebrow: isManager ? 'Control de asistencia' : 'Mi asistencia',
      title: isManager ? 'Registro de asistencia' : 'Mis marcaciones',
      subtitle: isManager
        ? 'Consulta, corrige y exporta las marcaciones de los practicantes.'
        : 'Revisa tus entradas, salidas y horas registradas.',
      actions: `<button class="btn btn-secondary btn-sm" type="button" id="att-refresh">${icon(
        'refresh',
      )} Actualizar</button>
        ${
          isManager
            ? `<button class="btn btn-primary btn-sm" type="button" id="att-manual">${icon(
                'plus',
              )} Registrar asistencia</button>`
            : ''
        }`,
    })}

    <div class="card toolbar">
      <div class="field narrow">
        <label for="att-from">Desde</label>
        <input class="input" type="date" id="att-from" value="${filters.from}" max="${today()}">
      </div>
      <div class="field narrow">
        <label for="att-to">Hasta</label>
        <input class="input" type="date" id="att-to" value="${filters.to}" max="${today()}">
      </div>
      <div class="field narrow">
        <label for="att-state">Estado</label>
        <select class="select" id="att-state">
          <option value="">Todos</option>
          <option value="presente">Presente</option>
          <option value="tarde">Tardanza</option>
          <option value="justificado">Justificado</option>
          <option value="permiso">Permiso</option>
          <option value="falta">Falta</option>
        </select>
      </div>
      ${
        isManager
          ? `<div class="field narrow">
              <label for="att-area">Área</label>
              <select class="select" id="att-area">
                <option value="">Todas</option>
                ${areaOptions}
              </select>
            </div>
            <div class="field">
              <label for="att-user">Practicante</label>
              <select class="select" id="att-user"><option value="">Todos</option></select>
            </div>
            <div class="field search">
              <label for="att-search">Buscar</label>
              <input class="input" type="search" id="att-search" placeholder="Nombre o DNI">
            </div>`
          : ''
      }
      <div class="toolbar-actions">
        <button class="btn btn-secondary btn-sm" type="button" id="att-today">Hoy</button>
        ${
          isManager
            ? `<button class="btn btn-secondary btn-sm" type="button" id="att-export">${icon(
                'download',
              )} XLSX</button>`
            : ''
        }
      </div>
    </div>

    <div class="stat-chips">
      <div class="stat-chip">${icon('clipboard')} Registros <strong data-att-stat="registros">0</strong></div>
      <div class="stat-chip">${icon('clock')} Horas <strong data-att-stat="horas">0</strong></div>
      <div class="stat-chip">${icon('alert')} Tardanzas <strong data-att-stat="tardanzas">0</strong></div>
      <div class="stat-chip">${icon('file-check')} Justificados <strong data-att-stat="justificados">0</strong></div>
    </div>

    <section class="card table-card">
      <div class="card-head">
        <div>
          <h2 class="card-title">Movimientos del periodo</h2>
          <p class="card-sub" id="att-count">Cargando registros…</p>
        </div>
        <span class="badge badge-neutral no-dot" id="att-range">${escapeHtml(fmtDateShort(filters.from))} — ${escapeHtml(
          fmtDateShort(filters.to),
        )}</span>
      </div>
      <div class="table-wrap" id="att-table">
        <div class="skeleton" style="height:260px;margin:14px"></div>
      </div>
    </section>`;

  const fromInput = root.querySelector('#att-from');
  const toInput = root.querySelector('#att-to');
  const stateInput = root.querySelector('#att-state');
  const areaInput = root.querySelector('#att-area');
  const userInput = root.querySelector('#att-user');
  const searchInput = root.querySelector('#att-search');
  const tableWrap = root.querySelector('#att-table');
  const countEl = root.querySelector('#att-count');
  const rangeEl = root.querySelector('#att-range');

  function fillPractitionerOptions() {
    if (!userInput) return;
    const current = filters.userId;
    const list = filters.areaId
      ? practitioners.filter((person) => String(person.area_id) === String(filters.areaId))
      : practitioners;
    userInput.innerHTML =
      '<option value="">Todos</option>' +
      list
        .map(
          (person) =>
            `<option value="${person.id}" ${String(person.id) === String(current) ? 'selected' : ''}>${escapeHtml(
              person.nombre_completo,
            )}</option>`,
        )
        .join('');
    const stillThere = list.some((person) => String(person.id) === String(current));
    if (!stillThere) {
      filters.userId = '';
      userInput.value = '';
    }
  }
  fillPractitionerOptions();

  function renderRows(data) {
    records = data.rows || [];
    recordById.clear();
    for (const row of records) recordById.set(Number(row.id), row);

    const stat = (name, value) => {
      const node = root.querySelector(`[data-att-stat="${name}"]`);
      if (node) node.textContent = value;
    };
    stat('registros', data.resumen?.registros ?? records.length);
    stat('horas', Number(data.resumen?.horas ?? 0).toFixed(1));
    stat('tardanzas', data.resumen?.tardanzas ?? 0);
    stat('justificados', data.resumen?.justificados ?? 0);
    countEl.textContent = `${records.length} registro(s) encontrados · ${escapeHtml(
      fmtDateShort(data.desde),
    )} al ${escapeHtml(fmtDateShort(data.hasta))}`;
    rangeEl.textContent = `${fmtDateShort(data.desde)} — ${fmtDateShort(data.hasta)}`;

    if (!records.length) {
      tableWrap.innerHTML = emptyState(
        'calendar',
        'Sin registros en el periodo',
        'Prueba con otro rango de fechas o registra la asistencia manualmente.',
      );
      return;
    }

    const head = isManager
      ? `<tr><th>Fecha</th><th>Practicante</th><th>Área</th><th>Entrada</th><th>Salida</th><th class="num">Horas</th><th>Estado</th><th>Origen</th><th></th></tr>`
      : `<tr><th>Fecha</th><th>Entrada</th><th>Salida</th><th class="num">Horas</th><th>Estado</th><th>Origen</th><th>Notas</th></tr>`;

    const body = records
      .map((row) => {
        const originBadge = `<span class="badge badge-neutral no-dot">${escapeHtml(
          ORIGEN_LABEL[row.origen] || row.origen || '—',
        )}</span>`;
        const geoLink =
          row.lat != null && row.lng != null
            ? `<a class="geo-link" href="https://www.google.com/maps?q=${encodeURIComponent(
                `${row.lat},${row.lng}`,
              )}" target="_blank" rel="noopener" title="Ver ubicación registrada" aria-label="Ver ubicación registrada">${icon(
                'pin',
              )}</a>`
            : '';
        const origin = `<span class="flex items-center gap-8">${originBadge}${geoLink}</span>`;
        const actions = isManager
          ? `<div class="row-actions">
              <button class="icon-btn" type="button" data-view="${row.user_id}" aria-label="Ver ficha">${icon(
                'user',
              )}</button>
              ${
                !row.automatico
                  ? `<button class="icon-btn" type="button" data-att-edit="${row.id}" aria-label="Editar registro">${icon(
                      'edit',
                    )}</button>`
                  : ''
              }
              ${
                isAdmin && !row.automatico
                  ? `<button class="icon-btn danger" type="button" data-att-del="${row.id}" aria-label="Eliminar registro">${icon(
                      'trash',
                    )}</button>`
                  : ''
              }
            </div>`
          : '';

        if (!isManager) {
          return `<tr>
            <td class="nowrap">${escapeHtml(fmtDateShort(row.fecha))}</td>
            <td class="hour-cell"><span class="in">${escapeHtml(fmtTime(row.entrada))}</span></td>
            <td class="hour-cell"><span class="out">${escapeHtml(fmtTime(row.salida))}</span></td>
            <td class="num hour-cell">${row.horas ? `${row.horas.toFixed(1)} h` : '—'}</td>
            <td>${attendanceBadge(row.estado)}</td>
            <td>${origin}</td>
            <td class="muted small" style="max-width:220px">${escapeHtml(row.notas || '—')}</td>
          </tr>`;
        }

        return `<tr>
          <td class="nowrap">${escapeHtml(fmtDateShort(row.fecha))}</td>
          <td>${personCell(row)}</td>
          <td>${areaTag(row.area_color, row.area_nombre)}</td>
          <td class="hour-cell"><span class="in">${escapeHtml(fmtTime(row.entrada))}</span></td>
          <td class="hour-cell"><span class="out">${escapeHtml(fmtTime(row.salida))}</span></td>
          <td class="num hour-cell">${row.horas ? `${row.horas.toFixed(1)} h` : '—'}</td>
          <td>${attendanceBadge(row.estado)}</td>
          <td>${origin}</td>
          <td>${actions}</td>
        </tr>`;
      })
      .join('');

    tableWrap.innerHTML = `<table class="table"><thead>${head}</thead><tbody>${body}</tbody></table>`;
  }

  async function load() {
    if (fromInput.value > toInput.value) {
      toast('La fecha de inicio no puede ser mayor que la fecha final.', 'warn');
      return;
    }
    tableWrap.innerHTML = '<div class="skeleton" style="height:220px;margin:14px"></div>';
    try {
      const data = await api(
        `/api/attendance${qs({
          from: filters.from,
          to: filters.to,
          estado: filters.estado,
          areaId: filters.areaId,
          userId: filters.userId,
          q: filters.q,
        })}`,
      );
      if (!root.isConnected) return;
      renderRows(data);
    } catch (error) {
      if (!root.isConnected) return;
      tableWrap.innerHTML = `<div class="notice warn" style="margin:14px">${icon('alert')}<span>${escapeHtml(
        error.message,
      )}</span></div>`;
    }
  }

  const applyDates = () => {
    filters.from = fromInput.value;
    filters.to = toInput.value;
    load();
  };
  fromInput.addEventListener('change', applyDates);
  toInput.addEventListener('change', applyDates);

  stateInput.addEventListener('change', () => {
    filters.estado = stateInput.value;
    load();
  });

  if (areaInput) {
    areaInput.addEventListener('change', () => {
      filters.areaId = areaInput.value;
      fillPractitionerOptions();
      load();
    });
  }
  if (userInput) {
    userInput.addEventListener('change', () => {
      filters.userId = userInput.value;
      load();
    });
  }
  if (searchInput) {
    const search = debounce(() => {
      filters.q = searchInput.value.trim();
      load();
    }, 320);
    searchInput.addEventListener('input', search);
  }

  root.querySelector('#att-today')?.addEventListener('click', () => {
    fromInput.value = today();
    toInput.value = today();
    applyDates();
  });
  root.querySelector('#att-refresh')?.addEventListener('click', () => load());

  root.querySelector('#att-manual')?.addEventListener('click', () => {
    openManualModal(
      practitioners.filter((person) => person.estado === 'activo'),
      { onSaved: load },
    );
  });

  root.querySelector('#att-export')?.addEventListener('click', async (event) => {
    const button = event.currentTarget;
    setButtonLoading(button, true);
    try {
      await downloadFile(
        `/api/reportes/export${qs({
          tipo: 'detalle',
          from: filters.from,
          to: filters.to,
          areaId: filters.areaId,
          userId: filters.userId,
        })}`,
        `asistencia-${filters.from}-a-${filters.to}.xlsx`,
      );
      toast('Descarga iniciada.', 'success');
    } catch (error) {
      toast(error.message, 'error');
    } finally {
      setButtonLoading(button, false);
    }
  });

  tableWrap.addEventListener('click', async (event) => {
    const edit = event.target.closest('[data-att-edit]');
    if (edit) {
      const record = recordById.get(Number(edit.dataset.attEdit));
      if (record) openEditAttendanceModal(record, { onSaved: load });
      return;
    }
    const remove = event.target.closest('[data-att-del]');
    if (remove) {
      const record = recordById.get(Number(remove.dataset.attDel));
      if (!record) return;
      const ok = await confirmDialog({
        title: 'Eliminar registro',
        message: `Se eliminará la marcación de ${record.nombres} ${record.apellidos} del ${fmtDateShort(
          record.fecha,
        )}. Esta acción no se puede deshacer.`,
        confirmText: 'Eliminar',
        danger: true,
      });
      if (!ok) return;
      try {
        await api(`/api/attendance/${record.id}`, { method: 'DELETE' });
        toast('Registro eliminado.', 'success');
        load();
      } catch (error) {
        toast(error.message, 'error');
      }
      return;
    }
    const view = event.target.closest('[data-view]');
    if (view) openPractitionerDrawer(Number(view.dataset.view));
  });

  await load();
}
