import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));

function sleep(ms) {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, ms));
}

function createClient(baseUrl) {
  let cookie = '';
  async function request(path, { method = 'GET', body, headers = {} } = {}) {
    const options = { method, headers: { ...headers }, redirect: 'manual' };
    if (cookie) options.headers.Cookie = cookie;
    if (body !== undefined) {
      options.headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(body);
    }
    const response = await fetch(`${baseUrl}${path}`, options);
    const setCookies =
      typeof response.headers.getSetCookie === 'function'
        ? response.headers.getSetCookie()
        : [response.headers.get('set-cookie')].filter(Boolean);
    if (setCookies.length) {
      const pairs = setCookies.map((value) => value.split(';')[0]).filter(Boolean);
      if (pairs.length) cookie = pairs.join('; ');
    }
    const text = await response.text();
    let data = null;
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
    return { status: response.status, headers: response.headers, data, text };
  }
  return { request, get cookie() { return cookie; } };
}

async function startServer({
  tempDir = mkdtempSync(join(tmpdir(), 'asiste-muni-test-')),
  cleanupTempDir = true,
} = {}) {
  const port = 4500 + Math.floor(Math.random() * 400);
  const dbPath = join(tempDir, 'test.db');
  const child = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    env: {
      ...process.env,
      PORT: String(port),
      HOST: '127.0.0.1',
      DB_PATH: dbPath,
      DEMO_SEED: '1',
      LOG_REQUESTS: '0',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stderr = '';
  child.stderr.on('data', (chunk) => {
    stderr += chunk.toString();
  });

  const baseUrl = `http://127.0.0.1:${port}`;
  let lastError = null;
  for (let attempt = 0; attempt < 160; attempt += 1) {
    if (child.exitCode !== null) {
      throw new Error(`El servidor terminó antes de iniciar.\n${stderr}`);
    }
    try {
      const response = await fetch(`${baseUrl}/api/health`);
      if (response.ok) {
        const data = await response.json();
        if (data.ok) {
          return {
            baseUrl,
            child,
            stderr: () => stderr,
            async stop({ cleanup = cleanupTempDir } = {}) {
              child.kill('SIGTERM');
              await Promise.race([
                new Promise((resolvePromise) => child.once('exit', resolvePromise)),
                sleep(2500).then(() => child.kill('SIGKILL')),
              ]);
              if (cleanup) rmSync(tempDir, { recursive: true, force: true });
            },
          };
        }
      }
      lastError = new Error(`Health respondió ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    await sleep(125);
  }
  child.kill('SIGKILL');
  if (cleanupTempDir) rmSync(tempDir, { recursive: true, force: true });
  throw new Error(`El servidor no inició: ${lastError?.message}\n${stderr}`);
}

function hhmmPlusMinutes(value, minutes) {
  const [h, m] = String(value).split(':').map(Number);
  const total = Math.min(h * 60 + m + minutes, 23 * 60 + 59);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

test('las cuentas nuevas y eliminadas se conservan al reiniciar', async () => {
  const tempDir = mkdtempSync(join(tmpdir(), 'asiste-muni-persistence-'));
  let server = null;
  const stamp = Date.now().toString().slice(-6);
  const practitionerEmail = `persistente.${stamp}@santarosa.gob.pe`;
  const deletedEmail = `eliminado.${stamp}@santarosa.gob.pe`;
  const supervisorEmail = `supervisor.persistente.${stamp}@santarosa.gob.pe`;
  const adminEmail = `admin.persistente.${stamp}@santarosa.gob.pe`;
  const password = 'Persistente123!';

  try {
    server = await startServer({ tempDir, cleanupTempDir: false });
    const admin = createClient(server.baseUrl);
    const login = await admin.request('/api/auth/login', {
      method: 'POST',
      body: { email: 'julianguapa717@gmail.com', password: '12345678' },
    });
    assert.equal(login.status, 200);

    const config = await admin.request('/api/config');
    const areaId = config.data.areas[0].id;
    const scheduleId = config.data.horarios[0].id;
    const today = (await fetch(`${server.baseUrl}/api/health`).then((response) => response.json())).time.date;

    async function createPractitioner(email, dni) {
      return admin.request('/api/practicantes', {
        method: 'POST',
        body: {
          nombres: 'Prueba',
          apellidos: `Persistencia ${stamp}`,
          dni,
          email,
          password,
          area_id: areaId,
          schedule_id: scheduleId,
          fecha_inicio: today,
        },
      });
    }

    const practitioner = await createPractitioner(practitionerEmail, `81${stamp}01`.slice(0, 8));
    assert.equal(practitioner.status, 200);
    const removed = await createPractitioner(deletedEmail, `82${stamp}01`.slice(0, 8));
    assert.equal(removed.status, 200);
    const deleted = await admin.request(`/api/practicantes/${removed.data.practicante.id}`, {
      method: 'DELETE',
    });
    assert.equal(deleted.status, 200);

    const supervisor = await admin.request('/api/supervisores', {
      method: 'POST',
      body: {
        nombres: 'Supervisora',
        apellidos: `Persistencia ${stamp}`,
        dni: `83${stamp}01`.slice(0, 8),
        email: supervisorEmail,
        password,
      },
    });
    assert.equal(supervisor.status, 200);

    const newAdmin = await admin.request('/api/administradores', {
      method: 'POST',
      body: {
        nombres: 'Administradora',
        apellidos: `Persistencia ${stamp}`,
        dni: `84${stamp}01`.slice(0, 8),
        email: adminEmail,
        password,
      },
    });
    assert.equal(newAdmin.status, 200);

    await server.stop({ cleanup: false });
    server = null;
    server = await startServer({ tempDir, cleanupTempDir: false });

    const persistedAdmin = createClient(server.baseUrl);
    const persistedLogin = await persistedAdmin.request('/api/auth/login', {
      method: 'POST',
      body: { email: adminEmail, password },
    });
    assert.equal(persistedLogin.status, 200);

    const practitioners = await persistedAdmin.request('/api/practicantes');
    assert.ok(practitioners.data.rows.some((row) => row.email === practitionerEmail));
    assert.ok(!practitioners.data.rows.some((row) => row.email === deletedEmail));

    const supervisors = await persistedAdmin.request('/api/supervisores');
    assert.ok(supervisors.data.rows.some((row) => row.email === supervisorEmail));
    const administrators = await persistedAdmin.request('/api/administradores');
    assert.ok(administrators.data.rows.some((row) => row.email === adminEmail));
  } finally {
    if (server) await server.stop({ cleanup: false });
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test('AsisteMuni · flujo integral de sitio, app y administración', async (t) => {
  const server = await startServer();
  t.after(async () => {
    await server.stop();
  });

  const admin = createClient(server.baseUrl);
  const practitionerClient = createClient(server.baseUrl);
  const stamp = Date.now().toString().slice(-6);
  const email = `practicante.${stamp}@santarosa.gob.pe`;
  const password = 'Practica123!';
  const newPassword = 'Practica456!';
  const dni = `79${stamp}0`.slice(0, 8);
  let practitionerId = null;
  let today = null;

  await t.test('el sitio público y los recursos de la PWA responden', async () => {
    const health = await fetch(`${server.baseUrl}/api/health`).then((r) => r.json());
    assert.equal(health.ok, true);
    assert.equal(health.app, 'asiste-muni');
    assert.match(health.time.date, /^\d{4}-\d{2}-\d{2}$/);
    today = health.time.date;

    const publico = await fetch(`${server.baseUrl}/api/publico`);
    assert.equal(publico.status, 200);
    const data = await publico.json();
    assert.ok(data.muni.muni_nombre.length > 3);
    assert.ok(Array.isArray(data.areas) && data.areas.length > 0);
    assert.ok(data.stats.practicantes > 0);

    for (const [path, type] of [
      ['/', 'text/html'],
      ['/app.html', 'text/html'],
      ['/css/app.css', 'text/css'],
      ['/js/app.js', 'text/javascript'],
      ['/manifest.webmanifest', 'application/manifest+json'],
      ['/sw.js', 'text/javascript'],
      ['/icons/icon-192.png', 'image/png'],
    ]) {
      const response = await fetch(`${server.baseUrl}${path}`);
      assert.equal(response.status, 200, `${path} debe responder 200`);
      assert.ok(
        (response.headers.get('content-type') || '').includes(type),
        `${path} debe tener tipo ${type}`,
      );
    }
  });

  await t.test('la sesión administrativa accede a todas las asistencias', async () => {
    const anonymous = await admin.request('/api/auth/me');
    assert.equal(anonymous.status, 401);

    const login = await admin.request('/api/auth/login', {
      method: 'POST',
      body: { email: 'julianguapa717@gmail.com', password: '12345678' },
    });
    assert.equal(login.status, 200);
    assert.equal(login.data.user.rol, 'admin');
    assert.ok(admin.cookie.includes('asiste_sid='));

    const me = await admin.request('/api/auth/me');
    assert.equal(me.status, 200);
    assert.equal(me.data.user.email, 'julianguapa717@gmail.com');

    const dashboard = await admin.request('/api/dashboard');
    assert.equal(dashboard.status, 200);
    assert.equal(dashboard.data.tipo, 'gestion');
    assert.ok(dashboard.data.kpis.activos > 0);
    assert.ok(Array.isArray(dashboard.data.hoy));
    assert.ok(Array.isArray(dashboard.data.areas));

    const config = await admin.request('/api/config');
    assert.equal(config.status, 200);
    assert.ok(config.data.settings.muni_nombre);
    assert.ok(config.data.horarios.length > 0);
    assert.ok(config.data.areas.length > 0);
  });

  await t.test('administración crea horario y practicante con acceso propio', async () => {
    const schedule = await admin.request('/api/horarios', {
      method: 'POST',
      body: {
        nombre: `Jornada de prueba ${stamp}`,
        hora_entrada: '08:00',
        hora_salida: '18:00',
        tolerancia_min: 15,
        dias: [1, 2, 3, 4, 5, 6, 7],
      },
    });
    assert.equal(schedule.status, 200);
    const scheduleId = schedule.data.horario.id;

    const config = await admin.request('/api/config');
    const areaId = config.data.areas[0].id;

    const created = await admin.request('/api/practicantes', {
      method: 'POST',
      body: {
        nombres: 'Elena',
        apellidos: `Prueba ${stamp}`,
        dni,
        email,
        password,
        area_id: areaId,
        schedule_id: scheduleId,
        telefono: '999 111 222',
        universidad: 'Universidad de Prueba',
        carrera: 'Gestión Pública',
        fecha_inicio: today,
        fecha_fin: '',
        estado: 'activo',
      },
    });
    assert.equal(created.status, 200);
    assert.equal(created.data.practicante.rol, 'practicante');
    assert.equal(created.data.practicante.email, email);
    practitionerId = created.data.practicante.id;

    const duplicate = await admin.request('/api/practicantes', {
      method: 'POST',
      body: {
        nombres: 'Otra',
        apellidos: 'Persona',
        dni,
        email: `otro.${stamp}@santarosa.gob.pe`,
        password,
        area_id: areaId,
        schedule_id: scheduleId,
        fecha_inicio: today,
        estado: 'activo',
      },
    });
    assert.equal(duplicate.status, 409);
  });

  await t.test('administración crea un supervisor con acceso propio', async () => {
    const supervisorEmail = `supervisor.${stamp}@santarosa.gob.pe`;
    const supervisorDni = `78${stamp}0`.slice(0, 8);
    const supervisorPassword = 'Super123!';
    const config = await admin.request('/api/config');
    const areaId = config.data.areas[0].id;
    const areaName = config.data.areas[0].nombre;

    const created = await admin.request('/api/supervisores', {
      method: 'POST',
      body: {
        nombres: 'Rosa',
        apellidos: `Supervisión ${stamp}`,
        dni: supervisorDni,
        email: supervisorEmail,
        password: supervisorPassword,
        area_id: areaId,
        telefono: '999 333 444',
        cargo: 'Supervisora de área',
        estado: 'activo',
      },
    });
    assert.equal(created.status, 200);
    assert.equal(created.data.supervisor.rol, 'supervisor');
    assert.equal(created.data.supervisor.area_id, areaId);
    assert.equal(created.data.supervisor.carrera, 'Supervisora de área');
    const supervisorId = created.data.supervisor.id;

    const list = await admin.request('/api/supervisores');
    assert.equal(list.status, 200);
    assert.ok(list.data.rows.some((row) => row.id === supervisorId));
    assert.ok(list.data.areas.length > 0);

    const supervisorClient = createClient(server.baseUrl);
    const login = await supervisorClient.request('/api/auth/login', {
      method: 'POST',
      body: { email: supervisorEmail, password: supervisorPassword },
    });
    assert.equal(login.status, 200);
    assert.equal(login.data.user.rol, 'supervisor');

    const dashboard = await supervisorClient.request('/api/dashboard');
    assert.equal(dashboard.status, 200);
    assert.equal(dashboard.data.tipo, 'gestion');
    assert.equal(dashboard.data.alcance, areaName);
    assert.ok(dashboard.data.hoy.every((row) => row.area_id === areaId));

    const forbidden = await supervisorClient.request('/api/supervisores');
    assert.equal(forbidden.status, 403);
    const forbiddenCreate = await supervisorClient.request('/api/supervisores', {
      method: 'POST',
      body: {},
    });
    assert.equal(forbiddenCreate.status, 403);

    const patched = await admin.request(`/api/supervisores/${supervisorId}`, {
      method: 'PATCH',
      body: { estado: 'inactivo' },
    });
    assert.equal(patched.status, 200);
    assert.equal(patched.data.supervisor.estado, 'inactivo');

    const blocked = await createClient(server.baseUrl).request('/api/auth/login', {
      method: 'POST',
      body: { email: supervisorEmail, password: supervisorPassword },
    });
    assert.equal(blocked.status, 403);
  });

  await t.test('el practicante entra con su correo y marca su jornada', async () => {
    const login = await practitionerClient.request('/api/auth/login', {
      method: 'POST',
      body: { email, password },
    });
    assert.equal(login.status, 200);
    assert.equal(login.data.user.rol, 'practicante');
    assert.equal(login.data.user.id, practitionerId);

    const dashboard = await practitionerClient.request('/api/dashboard');
    assert.equal(dashboard.status, 200);
    assert.equal(dashboard.data.tipo, 'practicante');
    assert.equal(dashboard.data.puedeMarcar, 'entrada');
    assert.equal(dashboard.data.requiereUbicacion, true);
    assert.ok(dashboard.data.horario.nombre.startsWith('Jornada de prueba'));

    const geoConfig = await admin.request('/api/config', {
      method: 'PATCH',
      body: { oficina_lat: -6.7712, oficina_lng: -79.8409, radio_m: 120 },
    });
    assert.equal(geoConfig.status, 200);
    assert.equal(geoConfig.data.settings.oficina_lat, '-6.7712');

    const sinUbicacion = await practitionerClient.request('/api/attendance/punch', {
      method: 'POST',
      body: {},
    });
    assert.equal(sinUbicacion.status, 400);
    assert.equal(sinUbicacion.data.code, 'UBICACION_REQUERIDA');

    const punch = await practitionerClient.request('/api/attendance/punch', {
      method: 'POST',
      body: { lat: -6.7712, lng: -79.8409 },
    });
    assert.equal(punch.status, 200);
    assert.equal(punch.data.accion, 'entrada');
    assert.ok(punch.data.registro.entrada);
    assert.equal(punch.data.registro.fecha, today);

    const attendance = await practitionerClient.request(
      `/api/attendance?from=${today}&to=${today}`,
    );
    assert.equal(attendance.status, 200);
    assert.equal(attendance.data.rows.length, 1);
    assert.equal(attendance.data.rows[0].user_id, practitionerId);
    assert.ok(attendance.data.rows[0].entrada);
    assert.ok(Math.abs(attendance.data.rows[0].lat - -6.7712) < 0.0001);
    assert.ok(Math.abs(attendance.data.rows[0].lng - -79.8409) < 0.0001);

    const fueraDeRadio = await practitionerClient.request('/api/attendance/punch', {
      method: 'POST',
      body: { lat: -6.8, lng: -79.9 },
    });
    assert.equal(fueraDeRadio.status, 400);
    assert.equal(fueraDeRadio.data.code, 'FUERA_DE_RADIO');

    const recordId = attendance.data.rows[0].id;
    const entrada = attendance.data.rows[0].entrada;
    const salida = hhmmPlusMinutes(entrada, 60);
    const patched = await admin.request(`/api/attendance/${recordId}`, {
      method: 'PATCH',
      body: salida > entrada ? { salida } : { entrada: '08:00', salida: '12:00' },
    });
    assert.equal(patched.status, 200);
    assert.ok(patched.data.registro.minutos >= 1);

    const ownDashboard = await practitionerClient.request('/api/dashboard');
    assert.equal(ownDashboard.data.puedeMarcar, null);
    assert.ok(ownDashboard.data.hoy.salida);

    await admin.request('/api/config', {
      method: 'PATCH',
      body: { oficina_lat: '', oficina_lng: '' },
    });
  });

  await t.test('la justificación del practicante llega a revisión y se aprueba', async () => {
    const created = await practitionerClient.request('/api/justificaciones', {
      method: 'POST',
      body: {
        fecha: today,
        motivo: 'Salud',
        detalle: 'Cita médica programada en el centro de salud del distrito.',
      },
    });
    assert.equal(created.status, 200);
    assert.equal(created.data.justificacion.estado, 'pendiente');
    const justificationId = created.data.justificacion.id;

    const pending = await admin.request('/api/justificaciones?estado=pendiente');
    assert.equal(pending.status, 200);
    assert.ok(pending.data.rows.some((row) => row.id === justificationId));

    const approved = await admin.request(`/api/justificaciones/${justificationId}`, {
      method: 'PATCH',
      body: { estado: 'aprobado', respuesta: 'Documento verificado por Recursos Humanos.' },
    });
    assert.equal(approved.status, 200);
    assert.equal(approved.data.estado, 'aprobado');

    const attendance = await practitionerClient.request(
      `/api/attendance?from=${today}&to=${today}`,
    );
    const record = attendance.data.rows.find((row) => row.user_id === practitionerId);
    assert.equal(record.estado, 'justificado');
    assert.match(record.notas || '', /Justificación aprobada/);
  });

  await t.test('reportes, CSV y constancia contienen la información del practicante', async () => {
    const from = `${today.slice(0, 7)}-01`;
    const report = await admin.request(`/api/reportes?from=${from}&to=${today}`);
    assert.equal(report.status, 200);
    const row = report.data.rows.find((item) => item.id === practitionerId);
    assert.ok(row, 'El practicante debe aparecer en el reporte');
    assert.ok(row.horas >= 0);
    assert.ok(report.data.totales.practicantes > 0);

    const summaryResponse = await fetch(
      `${server.baseUrl}/api/reportes/export?tipo=resumen&from=${from}&to=${today}`,
      { headers: { Cookie: admin.cookie } },
    );
    assert.equal(summaryResponse.status, 200);
    assert.ok((summaryResponse.headers.get('content-type') || '').includes('text/csv'));
    const summaryBytes = Buffer.from(await summaryResponse.arrayBuffer());
    assert.deepEqual([...summaryBytes.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
    const summaryText = summaryBytes.toString('utf8');
    assert.match(summaryText, /Apellidos,Nombres/);
    assert.ok(summaryText.includes(`Prueba ${stamp}`));

    const detailCsv = await admin.request(
      `/api/reportes/export?tipo=detalle&from=${from}&to=${today}`,
    );
    assert.equal(detailCsv.status, 200);
    assert.ok(detailCsv.text.split('\r\n').length > 2);
    assert.match(detailCsv.text, /Origen,Latitud,Longitud,Notas/);
    assert.ok(detailCsv.text.includes('-6.7712'));
    assert.ok(detailCsv.text.includes('-79.8409'));

    const certificate = await admin.request(
      `/api/constancia/${practitionerId}?from=${from}&to=${today}`,
    );
    assert.equal(certificate.status, 200);
    assert.ok((certificate.headers.get('content-type') || '').includes('text/html'));
    assert.ok(certificate.text.includes('Constancia de prácticas'));
    assert.ok(certificate.text.includes(`Elena Prueba ${stamp}`));
  });

  await t.test('los permisos por rol bloquean la administración', async () => {
    const reports = await practitionerClient.request('/api/reportes');
    assert.equal(reports.status, 403);
    const config = await practitionerClient.request('/api/config');
    assert.equal(config.status, 403);
    const create = await practitionerClient.request('/api/practicantes', {
      method: 'POST',
      body: {},
    });
    assert.equal(create.status, 403);
    const punchAsAdmin = await admin.request('/api/attendance/punch', {
      method: 'POST',
      body: {},
    });
    assert.equal(punchAsAdmin.status, 403);
  });

  await t.test('el practicante cambia su contraseña y vuelve a ingresar', async () => {
    const changed = await practitionerClient.request('/api/perfil/password', {
      method: 'PATCH',
      body: { actual: password, nueva: newPassword },
    });
    assert.equal(changed.status, 200);
    assert.equal(changed.data.ok, true);

    const logout = await practitionerClient.request('/api/auth/logout', { method: 'POST' });
    assert.equal(logout.status, 200);

    const oldLogin = await practitionerClient.request('/api/auth/login', {
      method: 'POST',
      body: { email, password },
    });
    assert.equal(oldLogin.status, 401);

    const newLogin = await practitionerClient.request('/api/auth/login', {
      method: 'POST',
      body: { email, password: newPassword },
    });
    assert.equal(newLogin.status, 200);
    assert.equal(newLogin.data.user.id, practitionerId);
  });

  await t.test('la sesión se cierra correctamente', async () => {
    const logout = await admin.request('/api/auth/logout', { method: 'POST' });
    assert.equal(logout.status, 200);
    const me = await admin.request('/api/auth/me');
    assert.equal(me.status, 401);
  });
});
