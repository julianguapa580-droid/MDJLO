/* AsisteMuni · reportes */

import {
  api,
  qs,
  state,
  escapeHtml,
  icon,
  fmtDateShort,
  toast,
  downloadFile,
  setButtonLoading,
  chartBars,
  progress,
  loadingView,
  emptyState,
} from '../lib.js';
import {
  today,
  monthStartDate,
  pageHead,
  personCell,
  areaTag,
  kpiCard,
  openConstanciaModal,
  openPractitionerDrawer,
} from './shared.js';

export async function renderReportes(root, ctx) {
  if (state.user.rol === 'practicante') {
    ctx.navigate('#/panel');
    return;
  }
  root.innerHTML = loadingView();

  const meta = await api('/api/practicantes');
  if (!root.isConnected) return;
  const areas = meta.areas || [];
  const practitioners = meta.rows || [];

  const filters = {
    from: monthStartDate(),
    to: today(),
    areaId: '',
    userId: '',
  };

  root.innerHTML = `
    ${pageHead({
      eyebrow: 'Analítica de asistencia',
      title: 'Reportes',
      subtitle: 'Horas, cumplimiento, tardanzas y faltas por practicante y por área.',
      actions: `<button class="btn btn-secondary btn-sm" type="button" id="rep-refresh">${icon(
        'refresh',
      )} Actualizar</button>
        <button class="btn btn-secondary btn-sm" type="button" data-export="detalle">${icon(
          'download',
        )} Excel detalle</button>
        <button class="btn btn-primary btn-sm" type="button" data-export="resumen">${icon(
          'download',
        )} Excel resumen</button>`,
    })}

    <div class="card toolbar report-toolbar">
      <div class="field narrow">
        <label for="rep-from">Desde</label>
        <input class="input" type="date" id="rep-from" value="${filters.from}" max="${today()}">
      </div>
      <div class="field narrow">
        <label for="rep-to">Hasta</label>
        <input class="input" type="date" id="rep-to" value="${filters.to}" max="${today()}">
      </div>
      <div class="field">
        <label for="rep-area">Área</label>
        <select class="select" id="rep-area">
          <option value="">Todas las áreas</option>
          ${areas.map((area) => `<option value="${area.id}">${escapeHtml(area.nombre)}</option>`).join('')}
        </select>
      </div>
      <div class="field" style="position:relative;min-width:220px">
        <label for="rep-user-search">Buscar practicante</label>
        <input class="input" type="search" id="rep-user-search" placeholder="Nombre, DNI o código" autocomplete="off">
        <div class="admin-list" id="rep-user-results" hidden style="margin-top:6px;max-height:240px;overflow:auto"></div>
      </div>
      <div class="toolbar-actions">
        <button class="btn btn-secondary btn-sm" type="button" id="rep-month">Este mes</button>
        <button class="btn btn-secondary btn-sm" type="button" id="rep-today">Hoy</button>
      </div>
    </div>

    <div class="kpi-grid" id="rep-kpis">
      <div class="skeleton" style="height:106px"></div>
      <div class="skeleton" style="height:106px"></div>
      <div class="skeleton" style="height:106px"></div>
      <div class="skeleton" style="height:106px"></div>
    </div>

    <div class="report-grid">
      <section class="card table-card">
        <div class="card-head">
          <div>
            <h2 class="card-title">Resumen por practicante</h2>
            <p class="card-sub" id="rep-count">Cargando reporte…</p>
          </div>
          <span class="badge badge-neutral no-dot" id="rep-range"></span>
        </div>
        <div class="table-wrap" id="rep-table">
          <div class="skeleton" style="height:260px;margin:14px"></div>
        </div>
      </section>

      <div class="dash-stack">
        <section class="card section-card">
          <div class="card-head">
            <div>
              <h2 class="card-title">Marcaciones por día</h2>
              <p class="card-sub" id="rep-chart-sub">Últimos días del periodo seleccionado.</p>
            </div>
          </div>
          <div id="rep-chart"><div class="skeleton" style="height:168px"></div></div>
        </section>

        <section class="card section-card">
          <div class="card-head">
            <div>
              <h2 class="card-title">Totales por área</h2>
              <p class="card-sub">Horas registradas y personas del área.</p>
            </div>
          </div>
          <div id="rep-areas"><div class="skeleton" style="height:160px"></div></div>
        </section>
      </div>
    </div>`;

  const fromInput = root.querySelector('#rep-from');
  const toInput = root.querySelector('#rep-to');
  const areaInput = root.querySelector('#rep-area');
  const userSearchInput = root.querySelector('#rep-user-search');
  const userResults = root.querySelector('#rep-user-results');
  const kpisEl = root.querySelector('#rep-kpis');
  const tableWrap = root.querySelector('#rep-table');
  const countEl = root.querySelector('#rep-count');
  const rangeEl = root.querySelector('#rep-range');
  const chartEl = root.querySelector('#rep-chart');
  const chartSub = root.querySelector('#rep-chart-sub');
  const areasEl = root.querySelector('#rep-areas');
  let report = null;

  function paintUserResults(query = '') {
    const normalize = (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es');
    const scoped = filters.areaId
      ? practitioners.filter((person) => String(person.area_id) === String(filters.areaId))
      : practitioners;
    const term = normalize(query.trim());
    const matches = term ? scoped.filter((person) => normalize([
      person.nombre_completo,
      person.dni,
      person.codigo_practicante,
    ].filter(Boolean).join(' ')).includes(term)) : [];
    userResults.hidden = !term;
    userResults.innerHTML = !term ? '' : matches.length
      ? matches.map((person) => `<button class="admin-row" type="button" data-rep-user="${person.id}" style="width:100%;text-align:left;background:transparent;border:0;cursor:pointer">
          <div class="grow"><strong>${escapeHtml(person.nombre_completo)}</strong><small>${escapeHtml([person.dni, person.codigo_practicante, person.area_nombre].filter(Boolean).join(' · '))}</small></div>
        </button>`).join('')
      : '<div class="empty"><p>No se encontraron practicantes con ese nombre, DNI o código.</p></div>';
  }

  function paintKpis(data) {
    const totals = data.totales;
    kpisEl.innerHTML = [
      kpiCard({
        label: 'Practicantes',
        value: totals.practicantes,
        iconName: 'users',
        foot: `${data.rows.filter((row) => row.diasAsistidos > 0).length} con asistencia`,
      }),
      kpiCard({
        label: 'Horas registradas',
        value: `${totals.horas.toFixed(1)} <small>h</small>`,
        iconName: 'clock',
        foot: `${totals.horasEsperadas.toFixed(1)} h esperadas en el periodo`,
      }),
      kpiCard({
        label: 'Cumplimiento',
        value: `${totals.cumplimiento}%`,
        iconName: 'chart',
        tone: totals.cumplimiento >= 80 ? '' : 'warn',
        foot: `${totals.diasAsistidos} día(s) asistidos en total`,
      }),
      kpiCard({
        label: 'Tardanzas y faltas',
        value: `${totals.tardanzas} <small>/ ${totals.faltas}</small>`,
        iconName: 'alert',
        tone: totals.faltas > 0 ? 'danger' : 'warn',
        foot: `${totals.justificados} justificado(s) · tardanza / falta`,
      }),
    ].join('');
  }

  function paintTable(data) {
    const rows = data.rows || [];
    countEl.textContent = `${rows.length} practicante(s) en el periodo`;
    rangeEl.textContent = `${fmtDateShort(data.desde)} — ${fmtDateShort(data.hasta)}`;
    if (!rows.length) {
      tableWrap.innerHTML = emptyState(
        'chart',
        'Sin datos en el periodo',
        'Ajusta las fechas o los filtros para ver resultados.',
      );
      return;
    }
    const body = rows
      .map(
        (row) => `<tr>
          <td>${personCell(row)}</td>
          <td>${areaTag(row.area_color, row.area_nombre)}</td>
          <td class="num tabular">${row.diasAsistidos}</td>
          <td class="num tabular">${row.tardanzas}</td>
          <td class="num tabular">${row.faltas}</td>
          <td class="num tabular strong">${row.horas.toFixed(1)} h</td>
          <td>
            <div class="compliance">${progress(row.cumplimiento)}<span>${row.cumplimiento}%</span></div>
          </td>
          <td>
            <div class="row-actions">
              <button class="icon-btn" type="button" data-view="${row.id}" aria-label="Ver ficha">${icon('user')}</button>
              <button class="icon-btn" type="button" data-constancia="${row.id}" aria-label="Generar constancia">${icon(
                'printer',
              )}</button>
            </div>
          </td>
        </tr>`,
      )
      .join('');
    tableWrap.innerHTML = `<table class="table">
      <thead><tr><th>Practicante</th><th>Área</th><th class="num">Días</th><th class="num">Tard.</th><th class="num">Faltas</th><th class="num">Horas</th><th>Cumplimiento</th><th></th></tr></thead>
      <tbody>${body}</tbody>
    </table>`;
  }

  function paintChart(data) {
    const serie = (data.serie || []).slice(-14);
    if (!serie.length) {
      chartEl.innerHTML = '<div class="chart-empty">Sin marcaciones en el periodo.</div>';
      chartSub.textContent = 'Sin datos para graficar.';
      return;
    }
    chartSub.textContent = `${fmtDateShort(serie[0].fecha)} al ${fmtDateShort(serie[serie.length - 1].fecha)}.`;
    chartEl.innerHTML = chartBars(serie, { labelMode: 'day' });
  }

  function paintAreas(data) {
    const areasWithData = data.areas || [];
    if (!areasWithData.length) {
      areasEl.innerHTML = emptyState('building', 'Sin áreas con datos', 'No hay horas registradas en el periodo.');
      return;
    }
    const max = Math.max(...areasWithData.map((area) => area.horas), 1);
    areasEl.innerHTML = `<div class="area-summary">${areasWithData
      .map(
        (area) => `<div class="area-summary-row">
          <span class="area-dot" style="background:${escapeHtml(area.color)}"></span>
          <div class="grow">
            <strong>${escapeHtml(area.nombre)}</strong>
            <small>${area.practicantes} practicante(s) · ${area.tardanzas} tardanza(s) · ${area.faltas} falta(s)</small>
            <div class="progress thin" style="margin-top:6px"><span style="width:${Math.round(
              (area.horas / max) * 100,
            )}%;background:${escapeHtml(area.color)}"></span></div>
          </div>
          <span class="area-hours">${area.horas.toFixed(1)} h</span>
        </div>`,
      )
      .join('')}</div>`;
  }

  async function load() {
    if (!fromInput.value || !toInput.value) return;
    if (fromInput.value > toInput.value) {
      toast('La fecha de inicio no puede ser mayor que la fecha final.', 'warn');
      return;
    }
    tableWrap.innerHTML = '<div class="skeleton" style="height:220px;margin:14px"></div>';
    try {
      const data = await api(
        `/api/reportes${qs({
          from: filters.from,
          to: filters.to,
          areaId: filters.areaId,
          userId: filters.userId,
        })}`,
      );
      if (!root.isConnected) return;
      report = data;
      paintKpis(data);
      paintTable(data);
      paintChart(data);
      paintAreas(data);
    } catch (error) {
      if (!root.isConnected) return;
      tableWrap.innerHTML = `<div class="notice warn" style="margin:14px">${icon('alert')}<span>${escapeHtml(
        error.message,
      )}</span></div>`;
      chartEl.innerHTML = '';
      areasEl.innerHTML = '';
    }
  }

  const applyDates = () => {
    filters.from = fromInput.value;
    filters.to = toInput.value;
    load();
  };
  fromInput.addEventListener('change', applyDates);
  toInput.addEventListener('change', applyDates);
  areaInput.addEventListener('change', () => {
    filters.areaId = areaInput.value;
    filters.userId = '';
    userSearchInput.value = '';
    userResults.hidden = true;
    load();
  });
  userSearchInput.addEventListener('input', () => {
    const hadSelectedUser = Boolean(filters.userId);
    filters.userId = '';
    paintUserResults(userSearchInput.value);
    if (hadSelectedUser) load();
  });
  userSearchInput.addEventListener('focus', () => paintUserResults(userSearchInput.value));
  userResults.addEventListener('click', (event) => {
    const button = event.target.closest('[data-rep-user]');
    if (!button) return;
    const selected = practitioners.find((person) => String(person.id) === button.dataset.repUser);
    if (!selected) return;
    filters.userId = String(selected.id);
    userSearchInput.value = `${selected.nombre_completo} · ${selected.dni}`;
    userResults.hidden = true;
    load();
  });

  root.querySelector('#rep-month')?.addEventListener('click', () => {
    fromInput.value = monthStartDate();
    toInput.value = today();
    applyDates();
  });
  root.querySelector('#rep-today')?.addEventListener('click', () => {
    fromInput.value = today();
    toInput.value = today();
    applyDates();
  });
  root.querySelector('#rep-refresh')?.addEventListener('click', () => load());

  root.querySelectorAll('[data-export]').forEach((button) => {
    button.addEventListener('click', async () => {
      setButtonLoading(button, true);
      try {
        await downloadFile(
          `/api/reportes/export${qs({
            tipo: button.dataset.export,
            from: filters.from,
            to: filters.to,
            areaId: filters.areaId,
            userId: filters.userId,
          })}`,
          `reporte-${button.dataset.export}-${filters.from}-a-${filters.to}.xlsx`,
        );
        toast('Descarga iniciada.', 'success');
      } catch (error) {
        toast(error.message, 'error');
      } finally {
        setButtonLoading(button, false);
      }
    });
  });

  tableWrap.addEventListener('click', (event) => {
    const constancia = event.target.closest('[data-constancia]');
    if (constancia && report) {
      const row = report.rows.find((item) => Number(item.id) === Number(constancia.dataset.constancia));
      if (!row) return;
      openConstanciaModal({
        userId: row.id,
        name: row.nombre_completo,
        from: report.desde,
        to: report.hasta,
      });
      return;
    }
    const view = event.target.closest('[data-view]');
    if (view) openPractitionerDrawer(Number(view.dataset.view));
  });

  await load();
}
