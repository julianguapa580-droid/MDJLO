/* AsisteMuni · supervisores */

import {
  api,
  state,
  escapeHtml,
  icon,
  badge,
  toast,
  setButtonLoading,
  showFormError,
  loadingView,
  emptyState,
  openModal,
  formValues,
  confirmDialog,
} from '../lib.js';
import { pageHead, personCell } from './shared.js';

export async function renderSupervisores(root, ctx) {
  if (state.user.rol !== 'admin') {
    ctx.navigate('#/panel');
    return;
  }
  root.innerHTML = loadingView();

  const [data, adminData] = await Promise.all([
    api('/api/supervisores'),
    api('/api/administradores'),
  ]);
  if (!root.isConnected) return;

  const areas = data.areas || [];
  let rows = data.rows || [];
  let adminRows = adminData.rows || [];

  root.innerHTML = `
    ${pageHead({
      eyebrow: 'Gestión de personas',
      title: 'Supervisores',
      subtitle: 'Cuentas que revisan la asistencia y las justificaciones de su área.',
      actions: `<button class="btn btn-secondary btn-sm" type="button" id="sup-refresh">${icon(
        'refresh',
      )} Actualizar</button>
        <button class="btn btn-primary btn-sm" type="button" id="sup-new">${icon(
          'plus',
        )} Nuevo supervisor</button>
        <button class="btn btn-secondary btn-sm" type="button" id="admin-new">${icon(
          'shield',
        )} Nuevo administrador</button>`,
    })}

    <div class="stat-chips">
      <div class="stat-chip">${icon('shield')} En lista <strong data-sup-stat="total">0</strong></div>
      <div class="stat-chip">${icon('check-circle')} Activos <strong data-sup-stat="activos">0</strong></div>
      <div class="stat-chip">${icon('user')} Inactivos <strong data-sup-stat="inactivos">0</strong></div>
      <div class="stat-chip">${icon('building')} Con área <strong data-sup-stat="areas">0</strong></div>
    </div>

    <div class="notice info" style="margin-bottom:14px">
      ${icon('shield')}
      <span>Un supervisor con área asignada solo ve la asistencia y las justificaciones de esa área.
      Si lo dejas sin área, supervisa todas las áreas de la municipalidad.</span>
    </div>

    <section class="card table-card">
      <div class="card-head">
        <div>
          <h2 class="card-title">Equipo de supervisión</h2>
          <p class="card-sub">Puedes editar sus datos, asignarles área o desactivar su acceso.</p>
        </div>
      </div>
      <div class="table-wrap" id="sup-table">
        <div class="skeleton" style="height:220px;margin:14px"></div>
      </div>
    </section>`;

  root.insertAdjacentHTML('beforeend', `
    <section class="card table-card" style="margin-top:18px">
      <div class="card-head">
        <div>
          <h2 class="card-title">Administradores</h2>
          <p class="card-sub">Cuentas con acceso completo a la gestión del sistema.</p>
        </div>
      </div>
      <div class="table-wrap" id="admin-table"></div>
    </section>`);

  const tableWrap = root.querySelector('#sup-table');
  const adminTableWrap = root.querySelector('#admin-table');

  function paintAdministrators(list) {
    adminRows = list;
    if (!adminRows.length) {
      adminTableWrap.innerHTML = emptyState('shield', 'Sin administradores', 'Crea una cuenta de administrador para comenzar.');
      return;
    }
    adminTableWrap.innerHTML = `<table class="table responsive-table">
      <thead><tr><th>Administrador</th><th>DNI</th><th>Correo</th><th>Estado</th><th></th></tr></thead>
      <tbody>${adminRows.map((row) => `<tr>
        <td>${personCell(row, row.id === Number(state.user.id) ? 'Tú' : 'Administrador')}</td>
        <td class="small nowrap" data-label="DNI">${escapeHtml(row.dni)}</td>
        <td class="small" data-label="Correo">${escapeHtml(row.email)}</td>
        <td data-label="Estado"><div class="cell-value">${badge(row.estado)}</div></td>
        <td class="cell-actions"><div class="row-actions">
          <button class="icon-btn" type="button" data-admin-edit="${row.id}" aria-label="Editar administrador">${icon('edit')}</button>
          ${row.id === Number(state.user.id) ? '' : `<button class="icon-btn danger" type="button" data-admin-delete="${row.id}" aria-label="Eliminar administrador">${icon('trash')}</button>`}
        </div></td>
      </tr>`).join('')}</tbody>
    </table>`;
  }

  function paint(list) {
    rows = list;
    const total = rows.length;
    const active = rows.filter((row) => row.estado === 'activo').length;
    const withArea = rows.filter((row) => row.area_id).length;
    const set = (name, value) => {
      const node = root.querySelector(`[data-sup-stat="${name}"]`);
      if (node) node.textContent = value;
    };
    set('total', total);
    set('activos', active);
    set('inactivos', total - active);
    set('areas', withArea);

    if (!rows.length) {
      tableWrap.innerHTML = emptyState(
        'shield',
        'Sin supervisores',
        'Crea la primera cuenta de supervisión para que pueda revisar la asistencia de su área.',
      );
      return;
    }

    tableWrap.innerHTML = `<table class="table table-supervisors responsive-table">
      <thead><tr><th>Supervisor</th><th>Área</th><th class="col-phone">Teléfono</th><th>Estado</th><th></th></tr></thead>
      <tbody>${rows
        .map(
          (row) => `<tr data-edit="${row.id}" class="row-link">
            <td>${personCell(
              row,
              [row.email, row.carrera].filter(Boolean).join(' · '),
            )}</td>
            <td data-label="Área"><div class="cell-value">${
              row.area_id
                ? `<span class="flex items-center gap-8 nowrap">
                    <span class="area-dot" style="background:${escapeHtml(
                      row.area_color || '#0d5c4a',
                    )}"></span>
                    <span>${escapeHtml(row.area_nombre || 'Sin área')}</span>
                  </span>`
                : '<span class="badge badge-neutral no-dot">Todas las áreas</span>'
            }</div></td>
            <td class="small nowrap col-phone" data-label="Teléfono">${escapeHtml(row.telefono || '—')}</td>
            <td data-label="Estado"><div class="cell-value">${badge(row.estado)}</div></td>
            <td class="cell-actions"><div class="row-actions">
              <button class="icon-btn" type="button" data-edit="${row.id}" aria-label="Editar supervisor">
                ${icon('edit')}
              </button>
              <button class="icon-btn danger" type="button" data-delete="${row.id}" aria-label="Eliminar supervisor">
                ${icon('trash')}
              </button>
            </div></td>
          </tr>`,
        )
        .join('')}</tbody>
    </table>`;
  }

  async function load() {
    tableWrap.innerHTML = '<div class="skeleton" style="height:200px;margin:14px"></div>';
    try {
      const [fresh, freshAdmins] = await Promise.all([
        api('/api/supervisores'),
        api('/api/administradores'),
      ]);
      if (!root.isConnected) return;
      paint(fresh.rows || []);
      paintAdministrators(freshAdmins.rows || []);
    } catch (error) {
      if (!root.isConnected) return;
      tableWrap.innerHTML = `<div class="notice warn" style="margin:14px">${icon(
        'alert',
      )}<span>${escapeHtml(error.message)}</span></div>`;
    }
  }

  const openForm = (person = null) => {
    openSupervisorModal(person, {
      areas,
      onSaved: load,
    });
  };

  root.querySelector('#sup-new')?.addEventListener('click', () => openForm());
  root.querySelector('#admin-new')?.addEventListener('click', () => openAdministratorModal(load));
  root.querySelector('#sup-refresh')?.addEventListener('click', () => load());
  tableWrap.addEventListener('click', (event) => {
    const remove = event.target.closest('[data-delete]');
    if (remove) {
      const person = rows.find((row) => Number(row.id) === Number(remove.dataset.delete));
      if (!person) return;
      confirmDialog({
        title: '¿Eliminar supervisor?',
        message: `Se eliminará la cuenta de ${person.nombres} ${person.apellidos}. Esta acción no se puede deshacer.`,
        confirmText: 'Eliminar supervisor',
        danger: true,
      }).then(async (confirmed) => {
        if (!confirmed) return;
        setButtonLoading(remove, true);
        try {
          await api(`/api/supervisores/${person.id}`, { method: 'DELETE' });
          toast('Supervisor eliminado.', 'success');
          await load();
        } catch (error) {
          setButtonLoading(remove, false);
          toast(error.message, 'error');
        }
      });
      return;
    }
    const edit = event.target.closest('[data-edit]');
    if (!edit) return;
    const person = rows.find((row) => Number(row.id) === Number(edit.dataset.edit));
    if (person) openForm(person);
  });

  adminTableWrap.addEventListener('click', (event) => {
    const edit = event.target.closest('[data-admin-edit]');
    if (edit) {
      const person = adminRows.find((row) => Number(row.id) === Number(edit.dataset.adminEdit));
      if (person) openAdministratorModal(load, person);
      return;
    }
    const remove = event.target.closest('[data-admin-delete]');
    if (!remove) return;
    const person = adminRows.find((row) => Number(row.id) === Number(remove.dataset.adminDelete));
    if (!person) return;
    confirmDialog({
      title: '¿Eliminar administrador?',
      message: `Se eliminará la cuenta de ${person.nombres} ${person.apellidos}. No puedes eliminar tu propia cuenta y debe quedar al menos un administrador activo.`,
      confirmText: 'Eliminar administrador',
      danger: true,
    }).then(async (confirmed) => {
      if (!confirmed) return;
      setButtonLoading(remove, true);
      try {
        await api(`/api/administradores/${person.id}`, { method: 'DELETE' });
        toast('Administrador eliminado.', 'success');
        await load();
      } catch (error) {
        setButtonLoading(remove, false);
        toast(error.message, 'error');
      }
    });
  });

  paint(rows);
  paintAdministrators(adminRows);
}

/* ------------------------------------------------------------------ formulario */

function openAdministratorModal(onSaved, person = null) {
  const isEdit = Boolean(person);
  const value = (key) => escapeHtml(person?.[key] ?? '');
  openModal({
    title: isEdit ? 'Editar administrador' : 'Nuevo administrador',
    subtitle: isEdit ? 'Actualiza los datos de acceso y el estado de la cuenta.' : 'Esta cuenta tendrá acceso completo a la gestión del sistema.',
    body: `<form id="admin-form" class="form-grid">
      <div class="field"><label for="af-nombres">Nombres</label><input class="input" id="af-nombres" name="nombres" value="${value('nombres')}" maxlength="80" required></div>
      <div class="field"><label for="af-apellidos">Apellidos</label><input class="input" id="af-apellidos" name="apellidos" value="${value('apellidos')}" maxlength="80" required></div>
      <div class="field"><label for="af-dni">DNI</label><input class="input" id="af-dni" name="dni" value="${value('dni')}" inputmode="numeric" pattern="\\d{8}" minlength="8" maxlength="8" placeholder="8 dígitos" required></div>
      <div class="field"><label for="af-email">Correo electrónico</label><input class="input" type="email" id="af-email" name="email" value="${value('email')}" maxlength="160" required></div>
      <div class="field span-2"><label for="af-password">${isEdit ? 'Nueva contraseña (opcional)' : 'Contraseña inicial'}</label><input class="input" type="password" id="af-password" name="password" minlength="8" maxlength="72" autocomplete="new-password" placeholder="${isEdit ? 'Déjala vacía para conservar la actual' : 'Mínimo 8 caracteres'}" ${isEdit ? '' : 'required'}></div>
      ${isEdit ? `<div class="field"><label for="af-state">Estado</label><select class="select" id="af-state" name="estado"><option value="activo" ${person.estado === 'activo' ? 'selected' : ''}>Activo</option><option value="inactivo" ${person.estado === 'inactivo' ? 'selected' : ''}>Inactivo</option></select></div>` : ''}
    </form>`,
    footer: `<button class="btn btn-secondary" type="button" data-close>Cancelar</button>
      <button class="btn btn-primary" type="button" id="af-save">${icon('check')} ${isEdit ? 'Guardar cambios' : 'Crear administrador'}</button>`,
    onMount(root, close) {
      root.querySelector('#af-save')?.addEventListener('click', async () => {
        const form = root.querySelector('#admin-form');
        if (!form.reportValidity()) return;
        const button = root.querySelector('#af-save');
        setButtonLoading(button, true);
        try {
          const payload = formValues(form);
          if (isEdit && !payload.password) delete payload.password;
          await api(isEdit ? `/api/administradores/${person.id}` : '/api/administradores', {
            method: isEdit ? 'PATCH' : 'POST',
            body: payload,
          });
          close();
          toast(isEdit ? 'Administrador actualizado.' : 'Administrador registrado.', 'success');
          onSaved?.();
        } catch (error) {
          setButtonLoading(button, false);
          showFormError(form, error.message);
        }
      });
    },
  });
}

function openSupervisorModal(person, { areas, onSaved }) {
  const isEdit = Boolean(person);
  const value = (key, fallback = '') => escapeHtml(person?.[key] ?? fallback);

  openModal({
    title: isEdit ? 'Editar supervisor' : 'Nuevo supervisor',
    subtitle: isEdit
      ? 'Actualiza sus datos, su área de supervisión o el estado de la cuenta.'
      : 'Completa los datos para generar su acceso con correo y contraseña.',
    size: 'modal-lg',
    body: `<form id="sup-form" class="form-grid">
      <div class="field">
        <label for="sf-nombres">Nombres</label>
        <input class="input" id="sf-nombres" name="nombres" value="${value('nombres')}" maxlength="80" required>
      </div>
      <div class="field">
        <label for="sf-apellidos">Apellidos</label>
        <input class="input" id="sf-apellidos" name="apellidos" value="${value('apellidos')}" maxlength="80" required>
      </div>
      <div class="field">
        <label for="sf-dni">DNI</label>
        <input class="input" id="sf-dni" name="dni" value="${value('dni')}" inputmode="numeric" pattern="\\d{8}"
          minlength="8" maxlength="8" placeholder="8 dígitos" required>
      </div>
      <div class="field">
        <label for="sf-email">Correo electrónico</label>
        <input class="input" type="email" id="sf-email" name="email" value="${value('email')}" maxlength="160" required>
      </div>
      <div class="field span-2">
        <label for="sf-password">${isEdit ? 'Nueva contraseña (opcional)' : 'Contraseña inicial'}</label>
        <input class="input" type="password" id="sf-password" name="password" minlength="8" maxlength="72"
          autocomplete="new-password" ${isEdit ? '' : 'required'} placeholder="${
            isEdit ? 'Déjala vacía para conservar la actual' : 'Mínimo 8 caracteres'
          }">
        <span class="hint">${
          isEdit
            ? 'Solo se actualizará si escribes una nueva contraseña.'
            : 'Comparte esta contraseña con el supervisor; podrá cambiarla desde su perfil.'
        }</span>
      </div>
      <div class="field">
        <label for="sf-area">Área de supervisión</label>
        <select class="select" id="sf-area" name="area_id">
          <option value="">Todas las áreas (supervisión general)</option>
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
        <label for="sf-cargo">Cargo / función</label>
        <input class="input" id="sf-cargo" name="cargo" value="${value('carrera')}" maxlength="120"
          placeholder="Ej. Coordinador del programa">
      </div>
      <div class="field">
        <label for="sf-phone">Teléfono</label>
        <input class="input" id="sf-phone" name="telefono" value="${value('telefono')}" maxlength="30" placeholder="Opcional">
      </div>
      <div class="field">
        <label for="sf-state">Estado</label>
        <select class="select" id="sf-state" name="estado">
          <option value="activo" ${!person || person.estado === 'activo' ? 'selected' : ''}>Activo</option>
          <option value="inactivo" ${person?.estado === 'inactivo' ? 'selected' : ''}>Inactivo</option>
        </select>
      </div>
    </form>`,
    footer: `<button class="btn btn-secondary" type="button" data-close>Cancelar</button>
      <button class="btn btn-primary" type="button" id="sf-save">${icon('check')} ${
        isEdit ? 'Guardar cambios' : 'Crear supervisor'
      }</button>`,
    onMount(root, close) {
      root.querySelector('#sf-save')?.addEventListener('click', async () => {
        const form = root.querySelector('#sup-form');
        if (!form.reportValidity()) return;
        const values = formValues(form);
        const button = root.querySelector('#sf-save');
        setButtonLoading(button, true);
        try {
          const payload = {
            nombres: values.nombres,
            apellidos: values.apellidos,
            dni: values.dni,
            email: values.email,
            area_id: values.area_id || '',
            cargo: values.cargo || '',
            telefono: values.telefono || '',
            estado: values.estado,
          };
          if (values.password) payload.password = values.password;
          if (isEdit) {
            await api(`/api/supervisores/${person.id}`, { method: 'PATCH', body: payload });
          } else {
            await api('/api/supervisores', { method: 'POST', body: payload });
          }
          close();
          toast(isEdit ? 'Supervisor actualizado.' : 'Supervisor registrado.', 'success');
          onSaved?.();
        } catch (error) {
          setButtonLoading(button, false);
          showFormError(form, error.message);
        }
      });
    },
  });
}
