/* AsisteMuni · justificaciones */

import {
  api,
  state,
  escapeHtml,
  icon,
  personName,
  fmtDateShort,
  badge,
  toast,
  confirmDialog,
  loadingView,
  emptyState,
  setButtonLoading,
  monthShort,
} from '../lib.js';
import {
  today,
  pageHead,
  areaTag,
  openJustificationModal,
  openRejectModal,
  reviewJustification,
} from './shared.js';

const TABS = [
  ['pendiente', 'Pendientes'],
  ['', 'Todas'],
  ['aprobado', 'Aprobadas'],
  ['rechazado', 'Rechazadas'],
];

export async function renderJustificaciones(root, ctx) {
  const isPractitioner = state.user.rol === 'practicante';
  root.innerHTML = loadingView();

  let rows = [];
  let puedeRevisar = !isPractitioner;
  let activeTab = 'pendiente';
  let rowById = new Map();

  root.innerHTML = `
    ${pageHead({
      eyebrow: isPractitioner ? 'Mis solicitudes' : 'Revisión de casos',
      title: isPractitioner ? 'Mis justificaciones' : 'Justificaciones',
      subtitle: isPractitioner
        ? 'Envía solicitudes por inasistencias o tardanzas y revisa la respuesta de Recursos Humanos.'
        : 'Aprueba o rechaza las solicitudes de los practicantes. Al aprobar, la asistencia se regulariza.',
      actions: `<button class="btn btn-secondary btn-sm" type="button" id="just-refresh">${icon(
        'refresh',
      )} Actualizar</button>
        ${
          isPractitioner
            ? `<button class="btn btn-primary btn-sm" type="button" id="just-new">${icon(
                'plus',
              )} Nueva justificación</button>`
            : ''
        }`,
    })}

    <div class="stat-chips">
      <div class="stat-chip">${icon('clock')} Pendientes <strong data-just-stat="pendiente">0</strong></div>
      <div class="stat-chip">${icon('check-circle')} Aprobadas <strong data-just-stat="aprobado">0</strong></div>
      <div class="stat-chip">${icon('x-circle')} Rechazadas <strong data-just-stat="rechazado">0</strong></div>
      <div class="stat-chip">${icon('file')} Total <strong data-just-stat="total">0</strong></div>
    </div>

    <div class="flex justify-between items-center gap-12" style="margin-bottom:14px;flex-wrap:wrap">
      <div class="tabs" id="just-tabs">
        ${TABS.map(
          ([value, label]) => `<button class="tab ${value === activeTab ? 'active' : ''}" type="button"
            data-tab="${value}">${label} <span data-tab-count="${value}"></span></button>`,
        ).join('')}
      </div>
      <span class="small muted" id="just-count"></span>
    </div>

    <div class="just-list" id="just-list">
      <div class="skeleton" style="height:160px;border-radius:14px"></div>
      <div class="skeleton" style="height:160px;border-radius:14px"></div>
    </div>`;

  const listEl = root.querySelector('#just-list');
  const countEl = root.querySelector('#just-count');

  function updateStats() {
    const counts = {
      pendiente: rows.filter((row) => row.estado === 'pendiente').length,
      aprobado: rows.filter((row) => row.estado === 'aprobado').length,
      rechazado: rows.filter((row) => row.estado === 'rechazado').length,
      total: rows.length,
    };
    Object.entries(counts).forEach(([key, value]) => {
      const node = root.querySelector(`[data-just-stat="${key}"]`);
      if (node) node.textContent = value;
    });
    root.querySelectorAll('[data-tab-count]').forEach((node) => {
      const value = node.dataset.tabCount;
      const count = value ? counts[value] || 0 : counts.total;
      node.textContent = count ? `(${count})` : '';
    });
    root.querySelectorAll('#just-tabs .tab').forEach((button) => {
      button.classList.toggle('active', button.dataset.tab === activeTab);
    });
  }

  function card(row) {
    const pending = row.estado === 'pendiente';
    const actions =
      pending && puedeRevisar
        ? `<button class="btn btn-soft btn-sm" type="button" data-approve="${row.id}">${icon('check')} Aprobar</button>
           <button class="btn btn-ghost btn-sm" type="button" data-reject="${row.id}">${icon('x')} Rechazar</button>`
        : pending
          ? '<span class="badge badge-pendiente">En revisión</span>'
          : '';
    const personMeta = isPractitioner
      ? ''
      : `<span class="flex items-center gap-8">${icon('user')} ${escapeHtml(personName(row))}</span>
         <span>·</span> ${areaTag(row.area_color, row.area_nombre)}
         <span>·</span>`;
    return `<article class="card just-card">
      <div class="just-date">
        <span class="d">${Number(String(row.fecha).slice(8, 10))}</span>
        <span class="m">${escapeHtml(monthShort(row.fecha))}</span>
      </div>
      <div class="just-body">
        <h3>${escapeHtml(row.motivo)} ${badge(row.estado)}</h3>
        <div class="just-meta">
          ${personMeta}
          <span>${escapeHtml(fmtDateShort(row.fecha))}</span>
          ${row.area_nombre && !isPractitioner ? '' : ''}
        </div>
        <p>${escapeHtml(row.detalle)}</p>
        ${
          row.respuesta
            ? `<div class="just-response"><strong>Respuesta de RR. HH.:</strong> ${escapeHtml(row.respuesta)}</div>`
            : ''
        }
      </div>
      <div class="just-actions">${actions}</div>
    </article>`;
  }

  function paintList() {
    const filtered = activeTab ? rows.filter((row) => row.estado === activeTab) : rows;
    countEl.textContent = `${filtered.length} solicitud(es)`;
    updateStats();
    if (!filtered.length) {
      listEl.innerHTML = emptyState(
        'file-check',
        activeTab === 'pendiente' ? 'Sin pendientes' : 'Sin solicitudes',
        activeTab === 'pendiente'
          ? 'Todas las justificaciones están revisadas. Buen trabajo.'
          : 'No hay justificaciones para este filtro.',
        isPractitioner
          ? `<button class="btn btn-primary btn-sm" type="button" data-empty-new>${icon(
              'plus',
            )} Nueva justificación</button>`
          : '',
      );
      listEl.querySelector('[data-empty-new]')?.addEventListener('click', () => {
        openJustificationModal({ onSaved: load });
      });
      return;
    }
    listEl.innerHTML = filtered.map(card).join('');
  }

  async function load() {
    listEl.innerHTML = '<div class="skeleton" style="height:160px;border-radius:14px"></div>';
    try {
      const data = await api('/api/justificaciones');
      if (!root.isConnected) return;
      rows = data.rows || [];
      puedeRevisar = Boolean(data.puedeRevisar);
      rowById = new Map(rows.map((row) => [Number(row.id), row]));
      paintList();
      ctx.refreshPending();
    } catch (error) {
      if (!root.isConnected) return;
      listEl.innerHTML = `<div class="notice warn">${icon('alert')}<span>${escapeHtml(error.message)}</span></div>`;
    }
  }

  root.querySelector('#just-tabs')?.addEventListener('click', (event) => {
    const tab = event.target.closest('[data-tab]');
    if (!tab) return;
    activeTab = tab.dataset.tab;
    paintList();
  });

  root.querySelector('#just-new')?.addEventListener('click', () => {
    openJustificationModal({ onSaved: load });
  });
  root.querySelector('#just-refresh')?.addEventListener('click', () => load());

  listEl.addEventListener('click', async (event) => {
    const approve = event.target.closest('[data-approve]');
    if (approve) {
      const row = rowById.get(Number(approve.dataset.approve));
      if (!row) return;
      const ok = await confirmDialog({
        title: 'Aprobar justificación',
        message: `Se aprobará la justificación de ${personName(row)} por ${fmtDateShort(
          row.fecha,
        )}. La asistencia de ese día se marcará como justificada.`,
        confirmText: 'Aprobar',
      });
      if (!ok) return;
      await reviewJustification(row.id, 'aprobado', '', {
        button: approve,
        onDone: () => {
          ctx.refreshPending();
          load();
        },
      });
      return;
    }
    const reject = event.target.closest('[data-reject]');
    if (reject) {
      const row = rowById.get(Number(reject.dataset.reject));
      if (!row) return;
      openRejectModal(row, {
        onDone: () => {
          ctx.refreshPending();
          load();
        },
      });
    }
  });

  await load();
}
