/* AsisteMuni · panel de control */

import {
  api,
  state,
  escapeHtml,
  icon,
  personName,
  fmtDateShort,
  fmtDateLong,
  fmtTime,
  humanHours,
  decimalHours,
  badge,
  estadoLabel,
  daysLabel,
  greeting,
  officialTime,
  toast,
  confirmDialog,
  setButtonLoading,
  chartBars,
  ring,
  emptyState,
  loadingView,
  updateClockOffset,
  requestPosition,
  openModal,
  weekdayShort,
} from '../lib.js';
import {
  firstName,
  pageHead,
  kpiCard,
  personCell,
  areaTag,
  attendanceBadge,
  openManualModal,
  openPractitionerDrawer,
  openJustificationModal,
  reviewJustification,
} from './shared.js';
import { registerDevice, verifyDevice } from '../webauthn.js';

export async function renderDashboard(root, ctx) {
  root.innerHTML = loadingView(state.user?.rol === 'practicante' ? 'practicante' : 'default');
  const data = await api('/api/dashboard');
  if (!root.isConnected) return;
  updateClockOffset(data.ahora);
  if (data.tipo === 'practicante') return renderPractitionerDashboard(root, ctx, data);
  return renderManagementDashboard(root, ctx, data);
}

/* ------------------------------------------------------------------ gestión */

async function openManualFromDashboard(button, ctx) {
  setButtonLoading(button, true);
  try {
    const data = await api('/api/practicantes?estado=activo');
    setButtonLoading(button, false);
    openManualModal(data.rows, { onSaved: () => ctx.reload() });
  } catch (error) {
    setButtonLoading(button, false);
    toast(error.message, 'error');
  }
}

function renderManagementDashboard(root, ctx, data) {
  const kpis = data.kpis;
  const laborables = kpis.laborables;

  const rows = data.hoy
    .slice(0, 8)
    .map(
      (row) => `<tr>
        <td>${personCell(row)}</td>
        <td>${areaTag(row.area_color, row.area_nombre)}</td>
        <td class="hour-cell">${row.entrada ? `<span class="in">${escapeHtml(fmtTime(row.entrada))}</span>` : '<span class="empty">—</span>'}</td>
        <td class="hour-cell">${row.salida ? `<span class="out">${escapeHtml(fmtTime(row.salida))}</span>` : '<span class="empty">—</span>'}</td>
        <td class="num hour-cell">${row.horas ? `${row.horas.toFixed(1)} h` : '—'}</td>
        <td>${attendanceBadge(row.estado)}</td>
        <td class="text-right">
          <button class="icon-btn" type="button" data-view="${row.id}" aria-label="Ver ficha de ${escapeHtml(
            personName(row),
          )}">${icon('chevron-right')}</button>
        </td>
      </tr>`,
    )
    .join('');

  const areaBars = data.areas
    .map(
      (area) => `<div>
        <div class="area-bar-head">
          <span class="area-bar-name"><i class="area-dot" style="background:${escapeHtml(
            area.color,
          )}"></i><span>${escapeHtml(area.nombre)}</span></span>
          <span class="area-bar-meta"><strong>${area.presentes}</strong>/${area.total} · ${area.porcentaje}%</span>
        </div>
        <div class="progress thin"><span style="width:${area.porcentaje}%;background:${escapeHtml(
          area.color,
        )}"></span></div>
      </div>`,
    )
    .join('');

  const pending = data.pendientes
    .map(
      (item) => `<div class="pending-item">
        <span class="avatar" style="background:#f7eccb;color:#6b4b00">${escapeHtml(
          `${(item.nombres || '').charAt(0)}${(item.apellidos || '').charAt(0)}`,
        )}</span>
        <div class="pending-info">
          <strong>${escapeHtml(`${item.nombres} ${item.apellidos}`)}</strong>
          <small>${escapeHtml(item.area_nombre || 'Sin área')} · ${escapeHtml(fmtDateShort(item.fecha))}</small>
          <p>${escapeHtml(item.motivo)} — ${escapeHtml(item.detalle)}</p>
        </div>
        <button class="btn btn-soft btn-sm" type="button" data-approve="${item.id}">Aprobar</button>
      </div>`,
    )
    .join('');

  const actions = `<button class="btn btn-secondary btn-sm" type="button" id="dash-refresh" aria-label="Actualizar panel">
      ${icon('refresh')} Actualizar
    </button>
    <button class="btn btn-primary btn-sm" type="button" id="dash-manual">
      ${icon('plus')} Registrar asistencia
    </button>`;

  root.innerHTML = `
    ${pageHead({
      eyebrow: 'Panel de control',
      title: `${greeting()}, ${escapeHtml(firstName(state.user))}.`,
      subtitle: `Esto es lo que está pasando hoy, ${escapeHtml(fmtDateLong(data.ahora.date))}. Alcance: ${escapeHtml(
        data.alcance,
      )}.`,
      actions,
    })}

    <div class="kpi-grid">
      ${kpiCard({
        label: 'Practicantes activos',
        value: kpis.activos,
        iconName: 'users',
        foot: `${laborables} con jornada programada hoy`,
      })}
      ${kpiCard({
        label: 'Asistieron hoy',
        value: `${kpis.asistieron}<small> / ${laborables}</small>`,
        iconName: 'user-check',
        foot: `<span class="today-dot">${kpis.enOficina} en oficina ahora</span>`,
      })}
      ${kpiCard({
        label: 'Tardanzas',
        value: kpis.tardanzas,
        iconName: 'clock',
        tone: 'warn',
        foot: `${kpis.justificados} asistencia(s) justificada(s)`,
      })}
      ${kpiCard({
        label: 'Sin marcación',
        value: kpis.sinMarcacion,
        iconName: 'alert',
        tone: kpis.sinMarcacion > 0 ? 'danger' : '',
        foot: `${kpis.horasHoy.toFixed(1)} h registradas hoy`,
      })}
    </div>

    <div class="dash-grid">
      <div class="dash-stack">
        <section class="card table-card">
          <div class="card-head">
            <div>
              <h2 class="card-title">Asistencia en tiempo real</h2>
              <p class="card-sub">Estado de los practicantes activos durante la jornada de hoy.</p>
            </div>
            <a class="card-link" href="#/asistencia">Ver todo ${icon('arrow-right')}</a>
          </div>
          <div class="table-wrap">
            ${
              rows
                ? `<table class="table compact">
                    <thead><tr><th>Practicante</th><th>Área</th><th>Entrada</th><th>Salida</th><th class="num">Horas</th><th>Estado</th><th></th></tr></thead>
                    <tbody>${rows}</tbody>
                  </table>`
                : emptyState('users', 'Sin practicantes activos', 'Registra al primer practicante para comenzar.')
            }
          </div>
          <div class="card-head" style="margin:0;padding:12px 18px;border-top:1px solid var(--line);align-items:center">
            <span class="small muted">Actualizado a las ${escapeHtml(data.ahora.time)}</span>
            <span class="small muted">${kpis.enOficina} persona(s) en la oficina</span>
          </div>
        </section>

        <section class="card section-card">
          <div class="card-head">
            <div>
              <h2 class="card-title">Asistencia de los últimos 7 días</h2>
              <p class="card-sub">Marcaciones por estado, del más antiguo al día de hoy.</p>
            </div>
            <a class="card-link" href="#/reportes">Reportes ${icon('arrow-right')}</a>
          </div>
          ${chartBars(data.semana)}
        </section>
      </div>

      <div class="dash-stack">
        <section class="card section-card">
          <div class="card-head">
            <div>
              <h2 class="card-title">Avance por área</h2>
              <p class="card-sub">Practicantes con marcación de hoy sobre el total del área.</p>
            </div>
          </div>
          ${
            areaBars
              ? `<div class="area-bars">${areaBars}</div>`
              : emptyState('building', 'Sin áreas con practicantes', 'Asigna practicantes a las áreas municipales.')
          }
        </section>

        <section class="card section-card">
          <div class="card-head">
            <div>
              <h2 class="card-title">Pendientes por revisar</h2>
              <p class="card-sub">Solicitudes de justificación esperando respuesta.</p>
            </div>
            <a class="card-link" href="#/justificaciones">Revisar ${icon('arrow-right')}</a>
          </div>
          ${
            pending
              ? `<div class="pending-list">${pending}</div>`
              : emptyState('check-circle', 'Todo al día', 'No hay justificaciones pendientes de revisión.')
          }
        </section>
      </div>
    </div>`;

  root.querySelector('#dash-refresh')?.addEventListener('click', () => ctx.reload());
  root.querySelector('#dash-manual')?.addEventListener('click', (event) =>
    openManualFromDashboard(event.currentTarget, ctx),
  );
  root.querySelectorAll('[data-view]').forEach((button) => {
    button.addEventListener('click', () => openPractitionerDrawer(Number(button.dataset.view)));
  });
  root.querySelectorAll('[data-approve]').forEach((button) => {
    button.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: 'Aprobar justificación',
        message:
          'Al aprobar, el día se marcará como justificado y la inasistencia dejará de contar como falta. ¿Deseas continuar?',
        confirmText: 'Aprobar',
      });
      if (!ok) return;
      await reviewJustification(Number(button.dataset.approve), 'aprobado', '', {
        button,
        onDone: () => {
          ctx.refreshPending();
          ctx.reload();
        },
      });
    });
  });

  const syncTimer = setInterval(() => {
    if (
      root.isConnected &&
      document.visibilityState === 'visible' &&
      !document.querySelector('.modal-backdrop, .drawer')
    ) {
      ctx.reload();
    }
  }, 30000);
  return () => clearInterval(syncTimer);
}

/* ------------------------------------------------------------------ practicante */

function renderPractitionerDashboard(root, ctx, data) {
  const resumen = data.resumen;
  const schedule = data.horario || {};
  const hoy = data.hoy;
  const periodo = data.periodo || {};
  let statusIcon = 'check';
  let statusTone = '';
  let statusTitle = 'Aún no registras tu ingreso';
  let statusSmall = data.nota || 'Usa el botón para marcar tu entrada de hoy.';

  if (hoy?.salida) {
    statusTitle = 'Jornada completada';
    statusSmall = `${fmtTime(hoy.entrada)} — ${fmtTime(hoy.salida)} · ${humanHours(hoy.minutos)}`;
  } else if (hoy?.entrada) {
    statusTitle = hoy.estado === 'tarde' ? 'Ingreso registrado con tardanza' : 'Ingreso registrado';
    statusSmall = `${fmtTime(hoy.entrada)} · ${
      hoy.estado === 'tarde' ? 'Después de la tolerancia' : 'Dentro de la tolerancia'
    }`;
    statusIcon = hoy.estado === 'tarde' ? 'alert' : 'check';
    statusTone = hoy.estado === 'tarde' ? 'warn' : '';
  } else if (['justificado', 'permiso', 'falta', 'descanso', 'fuera'].includes(data.estadoHoy)) {
    statusTitle = {
      justificado: 'Día justificado',
      permiso: 'Permiso registrado',
      falta: 'Día registrado como falta',
      descanso: 'Hoy no es día de prácticas',
      fuera: 'Fuera del periodo de prácticas',
    }[data.estadoHoy];
    statusSmall = data.nota || 'No corresponde marcación para el día de hoy.';
    statusIcon = 'info';
    statusTone = 'info';
  }

  const buttonLabel = data.puedeMarcar
    ? data.puedeMarcar === 'entrada'
      ? 'Marcar ingreso'
      : 'Marcar salida'
    : 'Jornada registrada';
  const buttonDisabled = !data.puedeMarcar || (data.requiereBiometria && !data.biometriaRegistrada);

  const weekDays = (data.semana || [])
    .map(
      (day) => `<div class="week-day ${escapeHtml(day.estado)} ${day.esHoy ? 'today' : ''}" title="${escapeHtml(
        estadoLabel(day.estado),
      )}">
        <span class="wd">${escapeHtml(weekdayShort(day.fecha).slice(0, 3))}</span>
        <span class="num">${Number(String(day.fecha).slice(8, 10))}</span>
        <span class="bar"></span>
        <span class="hrs">${day.minutos ? `${decimalHours(day.minutos)} h` : '—'}</span>
      </div>`,
    )
    .join('');

  const recent = (data.recientes || [])
    .slice(0, 7)
    .map(
      (row) => `<div class="record-row">
        <span class="r-date">${escapeHtml(fmtDateShort(row.fecha))}</span>
        <span>${escapeHtml(fmtTime(row.entrada))} — ${escapeHtml(fmtTime(row.salida))}</span>
        <span class="r-hours">${row.horas ? `${row.horas.toFixed(1)} h` : '—'}</span>
        <span class="r-state">${badge(row.estado)}</span>
      </div>`,
    )
    .join('');

  const justMini = (data.justificaciones || [])
    .slice(0, 3)
    .map(
      (row) => `<div class="just-mini-item">
        <span class="jm-icon">${icon('file-check')}</span>
        <div>
          <strong>${escapeHtml(row.motivo)}</strong>
          <small>${escapeHtml(fmtDateShort(row.fecha))}</small>
        </div>
        ${badge(row.estado)}
      </div>`,
    )
    .join('');

  root.innerHTML = `
    ${pageHead({
      eyebrow: 'Mi jornada',
      title: `${greeting()}, ${escapeHtml(firstName(state.user))}.`,
      subtitle: `Hoy es ${escapeHtml(fmtDateLong(data.ahora.date))}. Revisa tu jornada y mantén tu asistencia al día.`,
      actions: `<button class="btn btn-primary btn-sm" type="button" id="prac-just">${icon('file-check')} Justificar</button>`,
    })}

    <div class="dash-grid">
      <div class="dash-stack">
        <section class="card punch-card">
          <div class="punch-grid">
            <div>
              <div class="punch-top">
                <span class="punch-label">${hoy?.entrada ? 'Tu marcación de hoy' : 'Registro de asistencia'}</span>
                <span class="punch-live"><i></i> Hora oficial</span>
              </div>
              <div class="punch-clock">
                <span id="punch-clock">--:--</span><small id="punch-seconds">:--</small>
              </div>
              <p class="punch-date">${escapeHtml(fmtDateLong(data.ahora.date))}</p>

              <div class="punch-status">
                <span class="status-icon ${statusTone}">${icon(statusIcon)}</span>
                <div>
                  <strong>${escapeHtml(statusTitle)}</strong>
                  <small>${escapeHtml(statusSmall)}</small>
                </div>
              </div>

              ${
                data.requiereUbicacion
                  ? `<div class="geo-required" id="geo-required" data-state="pending">
                      <span class="geo-required-icon">${icon('pin')}</span>
                      <div class="geo-required-copy">
                        <strong>Ubicación obligatoria</strong>
                        <small id="geo-required-text">Activa la ubicación de tu celular para poder marcar.</small>
                      </div>
                      <button class="geo-required-btn" type="button" id="geo-activate">Activar</button>
                    </div>`
                  : ''
              }

              ${data.requiereBiometria ? `<div class="notice ${data.biometriaRegistrada ? '' : 'warn'}" style="margin:12px 0;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap">
                <span>${icon('shield')} ${data.biometriaRegistrada
                  ? `Verificación del dispositivo lista (${data.biometriaRegistrada} dispositivo(s)).`
                  : 'Registra la verificación de este dispositivo para habilitar tus marcaciones.'}</span>
                <button class="btn btn-secondary btn-sm" type="button" id="biometric-register">${icon('shield')} ${data.biometriaRegistrada ? 'Registrar otro dispositivo' : 'Registrar dispositivo'}</button>
              </div>` : ''}

              <div class="punch-actions">
                <button class="punch-btn" type="button" id="punch-btn" ${buttonDisabled ? 'disabled' : ''}>
                  ${icon(data.puedeMarcar === 'salida' ? 'logout' : 'clock')} ${buttonLabel}
                </button>
              </div>
              <p class="punch-note">
                ${
                  data.requiereUbicacion
                    ? 'La ubicación es obligatoria. Activa el GPS de tu celular y permite el acceso para marcar.'
                    : 'La hora la registra el servidor municipal. No depende de la hora de tu celular.'
                }
              </p>
            </div>

            <div class="punch-side">
              <div class="schedule-line">
                ${icon('clock')}
                <div>
                  <strong>${escapeHtml(schedule.nombre || 'Horario asignado')}</strong>
                  <small>${escapeHtml(schedule.entrada || '—')} — ${escapeHtml(
                    schedule.salida || '—',
                  )} · ${escapeHtml(daysLabel(schedule.dias))}</small>
                </div>
              </div>
              <div class="schedule-line">
                ${icon('building')}
                <div>
                  <strong>${escapeHtml(state.user.area_nombre || 'Sin área asignada')}</strong>
                  <small>${escapeHtml(schedule.nombre ? `Tolerancia de ${schedule.tolerancia || 0} min` : 'Coordinación de prácticas')}</small>
                </div>
              </div>
              <div class="schedule-line">
                ${icon('calendar')}
                <div>
                  <strong>Periodo de prácticas</strong>
                  <small>${escapeHtml(fmtDateShort(periodo.inicio))} — ${escapeHtml(
                    periodo.fin ? fmtDateShort(periodo.fin) : 'sin fecha fin',
                  )}</small>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section class="card section-card">
          <div class="card-head">
            <div>
              <h2 class="card-title">Tu semana</h2>
              <p class="card-sub">Del ${escapeHtml(fmtDateShort(data.semana?.[0]?.fecha))} al ${escapeHtml(
                fmtDateShort(data.semana?.[6]?.fecha),
              )}.</p>
            </div>
            <a class="card-link" href="#/asistencia">Mi asistencia ${icon('arrow-right')}</a>
          </div>
          <div class="week-strip">${weekDays}</div>
        </section>

        <section class="card section-card">
          <div class="card-head">
            <div>
              <h2 class="card-title">Registros recientes</h2>
              <p class="card-sub">Tus últimas marcaciones y su estado.</p>
            </div>
            <a class="card-link" href="#/asistencia">Ver todos ${icon('arrow-right')}</a>
          </div>
          ${recent ? `<div class="record-list">${recent}</div>` : emptyState('calendar', 'Sin registros todavía', 'Tus marcaciones aparecerán aquí.')}
        </section>
      </div>

      <div class="dash-stack">
        <section class="card section-card">
          <div class="card-head">
            <div>
              <h2 class="card-title">Avance del mes</h2>
              <p class="card-sub">Del ${escapeHtml(fmtDateShort(resumen.desde))} al ${escapeHtml(
                fmtDateShort(resumen.hasta),
              )}.</p>
            </div>
            <span class="badge badge-activo no-dot">${resumen.diasAsistidos} día(s)</span>
          </div>
          <div class="month-grid">
            ${ring(resumen.cumplimiento, 'cumplido')}
            <div class="mini-stat-grid">
              <div class="mini-stat"><strong>${resumen.diasAsistidos}</strong><span>Días asistidos</span></div>
              <div class="mini-stat"><strong>${resumen.tardanzas}</strong><span>Tardanzas</span></div>
              <div class="mini-stat"><strong>${resumen.faltas}</strong><span>Faltas</span></div>
              <div class="mini-stat"><strong>${resumen.justificados}</strong><span>Justificados</span></div>
            </div>
          </div>
          <div class="detail-list" style="margin-top:14px">
            <div class="detail-row"><span>Horas registradas</span><span>${resumen.horas.toFixed(1)} h</span></div>
            <div class="detail-row"><span>Horas esperadas</span><span>${resumen.horasEsperadas.toFixed(1)} h</span></div>
            <div class="detail-row"><span>Días del periodo</span><span>${resumen.diasTranscurridos} transcurridos</span></div>
          </div>
        </section>

        <section class="card section-card">
          <div class="card-head">
            <div>
              <h2 class="card-title">Mis justificaciones</h2>
              <p class="card-sub">${data.pendientes ? `${data.pendientes} pendiente(s) de revisión.` : 'Al día.'}</p>
            </div>
            <a class="card-link" href="#/justificaciones">Ver todas ${icon('arrow-right')}</a>
          </div>
          ${
            justMini
              ? `<div class="just-mini">${justMini}</div>`
              : emptyState('file-check', 'Sin justificaciones', 'Si faltaste o llegaste tarde, puedes enviar una solicitud.')
          }
          <button class="btn btn-soft btn-sm btn-block" type="button" id="prac-new-just" style="margin-top:12px">
            ${icon('plus')} Nueva justificación
          </button>
        </section>
      </div>
    </div>`;

  const tick = () => {
    const time = officialTime();
    const clock = root.querySelector('#punch-clock');
    const seconds = root.querySelector('#punch-seconds');
    if (clock) clock.textContent = time.time;
    if (seconds) seconds.textContent = `:${time.seconds}`;
  };
  tick();
  const timer = setInterval(tick, 1000);

  let lastPosition = null;
  let lastGeoError = 'unavailable';
  const geoBox = root.querySelector('#geo-required');
  const geoText = root.querySelector('#geo-required-text');
  const geoButton = root.querySelector('#geo-activate');

  function geoMessage(code) {
    switch (code) {
      case 'denied':
        return 'Permiso denegado. Habilita la ubicación para este sitio en tu navegador.';
      case 'unavailable':
        return 'El GPS está apagado o sin señal. Enciéndelo y vuelve a intentarlo.';
      case 'timeout':
        return 'No obtuvimos tu ubicación a tiempo. Reintenta desde un lugar abierto.';
      case 'insecure':
        return 'La ubicación solo funciona con una conexión segura (HTTPS).';
      case 'unsupported':
        return 'Tu navegador no permite obtener la ubicación.';
      default:
        return 'No pudimos obtener tu ubicación. Revisa los permisos del navegador.';
    }
  }

  function setGeoState(state, text) {
    if (!geoBox) return;
    geoBox.dataset.state = state;
    if (text && geoText) geoText.textContent = text;
    if (geoButton) geoButton.hidden = state === 'ready' || state === 'checking';
  }

  function geoReadyText(result) {
    const accuracy = Math.round(result.accuracy || 0);
    return accuracy > 0 ? `Ubicación activa · precisión ±${accuracy} m` : 'Ubicación activa.';
  }

  async function ensureLocation() {
    if (lastPosition && Date.now() - lastPosition.at < 45000) return lastPosition;
    setGeoState('checking', 'Solicitando tu ubicación…');
    const result = await requestPosition({ timeout: 20000 });
    if (result.ok) {
      lastPosition = result;
      setGeoState('ready', geoReadyText(result));
      return result;
    }
    lastGeoError = result.code;
    setGeoState('error', geoMessage(result.code));
    return null;
  }

  function openGeoHelp(code = lastGeoError) {
    const insecure = code === 'insecure';
    const steps =
      code === 'denied'
        ? `<ol>
            <li>Abre los <strong>ajustes de tu celular</strong> y activa <strong>Ubicación / GPS</strong>.</li>
            <li>En el navegador, toca el <strong>candado</strong> junto a la dirección del sitio y permite <strong>Ubicación</strong>.</li>
            <li>Vuelve a esta pantalla y toca <strong>Reintentar</strong>.</li>
          </ol>`
        : code === 'unavailable'
          ? `<ol>
              <li>Activa la <strong>ubicación (GPS)</strong> de tu celular.</li>
              <li>Ubícate cerca de una ventana o al aire libre para que el GPS tenga señal.</li>
              <li>Toca <strong>Reintentar</strong>.</li>
            </ol>`
          : code === 'timeout'
            ? `<ol>
                <li>Verifica que la <strong>ubicación del celular</strong> esté activa.</li>
                <li>Sal a un lugar abierto y espera unos segundos.</li>
                <li>Toca <strong>Reintentar</strong>.</li>
              </ol>`
            : `<ol>
                <li>Verifica que el navegador tenga permiso de <strong>ubicación</strong> para este sitio.</li>
                <li>Activa el <strong>GPS</strong> del celular y toca <strong>Reintentar</strong>.</li>
              </ol>`;

    const modal = openModal({
      title: 'Activa tu ubicación para marcar',
      subtitle: 'La municipalidad exige verificar dónde registras tu asistencia.',
      body: `<div class="geo-help">
        ${
          insecure
            ? `<div class="notice warn">${icon('alert')}<span>Este sitio se abrió sin conexión segura. El navegador solo comparte la ubicación por <strong>HTTPS</strong> (o en <code>localhost</code>). Pide al administrador que publique la app con HTTPS.</span></div>`
            : ''
        }
        <div class="notice warn" id="geo-help-error">${icon('alert')}<span>${escapeHtml(geoMessage(code))}</span></div>
        <p class="geo-help-lead">Sigue estos pasos en tu celular:</p>
        ${steps}
        <p class="geo-help-foot">Tu ubicación se envía únicamente al registrar la asistencia.</p>
      </div>`,
      footer: `<button class="btn btn-secondary" type="button" data-close>Cerrar</button>
        <button class="btn btn-primary" type="button" id="geo-retry">${icon('pin')} Reintentar</button>`,
    });

    const retry = modal.root?.querySelector('#geo-retry');
    retry?.addEventListener('click', async () => {
      setButtonLoading(retry, true);
      const result = await requestPosition({ timeout: 20000 });
      setButtonLoading(retry, false);
      if (!result.ok) {
        lastGeoError = result.code;
        const note = modal.root?.querySelector('#geo-help-error');
        if (note) {
          note.innerHTML = `${icon('alert')}<span>${escapeHtml(geoMessage(result.code))}</span>`;
        }
        setGeoState('error', geoMessage(result.code));
        return;
      }
      lastPosition = result;
      setGeoState('ready', geoReadyText(result));
      modal.close();
      punchButton?.click();
    });
  }

  const punchButton = root.querySelector('#punch-btn');
  root.querySelector('#biometric-register')?.addEventListener('click', async (event) => {
    const button = event.currentTarget;
    setButtonLoading(button, true);
    try {
      const { options, challengeId } = await api('/api/biometria/registro/opciones', { method: 'POST', body: {} });
      const credential = await registerDevice(options);
      await api('/api/biometria/registro/verificar', {
        method: 'POST',
        body: { challengeId, credential },
      });
      toast('Verificación de este dispositivo registrada.', 'success');
      ctx.reload();
    } catch (error) {
      setButtonLoading(button, false);
      toast(error.message, 'error');
    }
  });

  if (punchButton && !buttonDisabled) {
    punchButton.addEventListener('click', async () => {
      setButtonLoading(punchButton, true);
      try {
        const body = {};
        if (data.requiereUbicacion) {
          const position = await ensureLocation();
          if (!position) {
            setButtonLoading(punchButton, false);
            openGeoHelp();
            return;
          }
          body.lat = position.lat;
          body.lng = position.lng;
        }
        if (data.requiereBiometria) {
          const { options, challengeId } = await api('/api/biometria/autenticacion/opciones', { method: 'POST', body: {} });
          body.challengeId = challengeId;
          body.credential = await verifyDevice(options);
        }
        const result = await api('/api/attendance/punch', { method: 'POST', body });
        toast(result.mensaje || 'Marcación registrada.', 'success');
        ctx.reload();
      } catch (error) {
        setButtonLoading(punchButton, false);
        toast(error.message, 'error');
        if (error.data?.code === 'UBICACION_REQUERIDA') openGeoHelp('unavailable');
        if (error.data?.code === 'BIOMETRIA_NO_REGISTRADA') ctx.reload();
      }
    });
  }

  if (data.requiereUbicacion && geoBox) {
    geoButton?.addEventListener('click', () => ensureLocation());
    setGeoState('pending', 'Activa la ubicación de tu celular para poder marcar.');
    ensureLocation();
  }

  root.querySelector('#prac-just')?.addEventListener('click', () => {
    openJustificationModal({ onSaved: () => ctx.reload() });
  });
  root.querySelector('#prac-new-just')?.addEventListener('click', () => {
    openJustificationModal({ onSaved: () => ctx.reload() });
  });

  return () => clearInterval(timer);
}
