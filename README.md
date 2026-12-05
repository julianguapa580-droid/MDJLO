# AsisteMuni

Sitio público y aplicación web instalable para gestionar la asistencia de practicantes de una municipalidad. En producción, web y aplicación Android guardan las cuentas y asistencias en PostgreSQL de Supabase mediante el servidor Node.js. En desarrollo local puede usarse SQLite.

La demostración usa la **Municipalidad Distrital de Jose Leonardo Ortiz**. El administrador puede cambiar los datos institucionales, el logo, el fondo, las áreas y los horarios desde **Configuración**.

## Funciones

### Aplicación y permisos

| Rol | Funciones principales |
| --- | --- |
| **Administrador** | Gestiona otros administradores, supervisores y practicantes; administra áreas, horarios y configuración; revisa asistencia y justificaciones; descarga reportes Excel y emite constancias. |
| **Supervisor** | Registra, edita y elimina practicantes; consulta y corrige asistencia y revisa justificaciones. Su alcance depende del área asignada; sin área asignada puede ver todas. |
| **Practicante** | Marca entrada y salida, consulta horarios, asistencia y horas, envía justificaciones y descarga su constancia. |

### Asistencia y reportes

- La hora de entrada y salida la genera el servidor (`America/Lima` por defecto), no el reloj del teléfono.
- Las tardanzas y faltas se calculan según el horario, los días asignados y la tolerancia. Si no hay marcación al finalizar el horario, el sistema muestra la falta automáticamente.
- El administrador y el supervisor pueden registrar marcaciones manuales y corregir registros.
- Los practicantes pueden buscarse por nombre o DNI en los formularios que los solicitan.
- Las justificaciones pasan por revisión de administración o supervisión. Al aprobarlas, la asistencia del día queda regularizada.
- Los reportes de resumen y detalle se descargan como archivos **`.xlsx`**, compatibles con Excel. Los DNI se exportan como texto para conservar ceros iniciales.
- Las constancias de prácticas se generan para imprimir o guardar como PDF desde el navegador.

### Cuentas y configuración

- El administrador puede crear, editar y eliminar cuentas de administrador, supervisor y practicante.
- El supervisor puede registrar, editar y eliminar practicantes dentro de su alcance de área.
- Al crear o editar un practicante se asignan el horario, los días de asistencia, el área y el periodo de prácticas.
- El sitio público y la aplicación permiten elegir tema claro u oscuro.
- En **Configuración → Municipalidad** se pueden subir el logo y la imagen de fondo institucional.

### Ubicación y verificación biométrica

- En instalaciones nuevas, el requisito de ubicación GPS está activado. El administrador puede cambiarlo y configurar las coordenadas y el radio del local.
- La verificación biométrica es opcional en instalaciones nuevas. Si el administrador la activa, cada practicante debe registrar su dispositivo y verificarlo en cada entrada y salida.
- La verificación usa WebAuthn y el autenticador disponible en el dispositivo. El equipo puede solicitar rostro, huella o el método de desbloqueo configurado, como PIN. El sitio no recibe ni guarda imágenes de rostro o huellas; almacena las credenciales criptográficas necesarias para verificar las marcaciones.
- El registro biométrico y el GPS requieren **HTTPS** en teléfonos y otros dispositivos. `localhost` solo es seguro en el propio dispositivo que ejecuta el servidor.

### PWA y APK

La aplicación es una **PWA**: se puede instalar desde Chrome en Android, Safari en iPhone o Chrome/Edge en escritorio. El service worker guarda la interfaz para abrirla sin conexión; las consultas, marcaciones y cambios requieren conexión con el servidor.

La APK Android es una envoltura WebView que abre la aplicación publicada en el servidor; no ejecuta su propio backend ni base de datos. El servidor predeterminado de la APK 1.0.6 es `http://10.42.26.196:3000`, la dirección de esta PC en la red Wi-Fi, para que el celular se conecte al servidor local cuando se ejecuta `npm start`. Dentro de la app, la dirección se puede cambiar sin recompilar desde **Configuración → Servidor de la aplicación** o desde **Mi perfil**, con el botón **Cambiar servidor**.

## Tecnología

- Node.js **22.13 o superior** (recomendado Node 24).
- `node:http` para el servidor y PostgreSQL en Supabase para los datos de producción.
- SQLite local (`node:sqlite`) cuando `DATABASE_URL` no está configurada y `NODE_ENV` no es `production`.
- `@simplewebauthn/server` para verificar las respuestas WebAuthn en el servidor.
- Frontend en HTML, CSS y JavaScript puro, con rutas por hash y sin proceso de compilación.
- Contraseñas con `scrypt`; sesiones en cookies `HttpOnly`, firmadas con HMAC.
- No usa CDN. Los archivos del sitio se sirven desde `public/`.

## Ejecutar en desarrollo

Instala dependencias y ejecuta el servidor:

```bash
npm ci
npm start
```

Abre <http://localhost:3000/> para el sitio público o <http://localhost:3000/app.html> para la aplicación. Para desarrollo con recarga automática:

```bash
npm run dev
```

En desarrollo local, la base se crea en `data/asiste.db`. En producción, define `DATABASE_URL` con la cadena de conexión PostgreSQL del proyecto Supabase; el servidor crea las tablas que falten al iniciar. La APK Android carga `/app.html` desde `http://10.42.26.196:3000`, así que comparte el mismo backend y la misma base de datos que la web local.

### APK conectada al servidor local

Para que el celular use el servidor que se ejecuta con `npm start`:

1. Ejecuta `npm start` en la PC y confirma que abre <http://localhost:3000/>.
2. Conecta el celular a la **misma red Wi-Fi** que la PC.
3. En la PC, averigua la IP local con `ipconfig` (por ejemplo `10.42.26.196`).
4. En la APK, usa **Configurar servidor** o **Cambiar servidor** y escribe `http://IP-DE-LA-PC:3000` (no uses `localhost`: en el celular apunta al propio teléfono).
5. Si no conecta, permite Node.js en el Firewall de Windows para redes privadas.

La IP puede cambiar si el router la reasigna; en ese caso actualiza la dirección desde la app o asigna una IP fija a la PC.

### Datos de demostración

En una base nueva, los datos de demostración se cargan automáticamente:

| Rol | Correo | Contraseña |
| --- | --- | --- |
| Administrador | `julianguapa717@gmail.com` | `12345678` |
| Supervisor | `supervisor@santarosa.gob.pe` | `12345678` |
| Practicante | `josemoncada200@gmail.com` | `12345678` |

Para una instalación real, define `DEMO_SEED=0` antes del primer arranque y cambia la contraseña inicial del administrador. No uses estas cuentas de demostración en producción.

## Variables de entorno

| Variable | Valor por defecto | Descripción |
| --- | --- | --- |
| `PORT` | `3000` | Puerto HTTP del servidor. |
| `HOST` | `0.0.0.0` | Interfaz de escucha. Para acceso solo local, usa `127.0.0.1`. |
| `DB_PATH` | `data/asiste.db` | Ruta del archivo SQLite. |
| `DATABASE_URL` | — | Cadena de conexión PostgreSQL de Supabase. Obligatoria en producción; guárdala como secreto en Render. |
| `DB_POOL_MAX` | `5` | Número máximo de conexiones PostgreSQL del servidor. |
| `DATABASE_SSL` | `verify` | `verify` valida el certificado; `no-verify` lo omite (útil detrás de un proxy o antivirus local); `disable` desactiva TLS (solo conexiones locales). |
| `SESSION_SECRET` | guardado en la base de datos | Opcional; si se define, guárdalo como secreto en Render. Si se omite, se crea una clave persistente en `settings` al iniciar. |
| `APP_TZ` | `America/Lima` | Zona horaria para fechas y marcaciones. |
| `DEMO_SEED` | activado local; desactivado en producción | Usa `0` para impedir datos de demostración o `1` para cargarlos explícitamente. |
| `SESSION_HOURS` | `12` | Duración de la sesión. |
| `SECURE_COOKIES` | desactivado | Usa `1` en producción con HTTPS para marcar la cookie como segura. |
| `LOG_REQUESTS` | desactivado | Usa `1` para registrar peticiones en la consola. |

Ejemplo en PowerShell:

```powershell
$env:PORT="8080"
$env:DEMO_SEED="0"
npm start
```

## Base de datos y respaldos

En producción, Supabase PostgreSQL guarda las cuentas, horarios, asistencia, justificaciones, configuración y credenciales públicas de los dispositivos biométricos. Las tablas activan Row Level Security y el navegador no conecta directamente a la base; únicamente accede a través del backend autenticado. Para respaldar una base SQLite local, detén el servidor y copia `data/asiste.db` junto con `asiste.db-wal` y `asiste.db-shm` si existen.

Para copiar los datos de desarrollo local a una base Supabase vacía, detén el servidor local, configura `DATABASE_URL` en la terminal de forma segura y ejecuta:

```powershell
node tools/migrate-sqlite-to-supabase.js
```

El migrador conserva los IDs y relaciones. Se detiene si encuentra registros en las tablas de destino para evitar mezclar datos. No agregues `DATABASE_URL`, archivos `.db` ni respaldos al repositorio.

En el servicio Render configura `DATABASE_URL` y `NODE_ENV=production` desde el panel de variables de entorno. Obtén la cadena PostgreSQL en Supabase → **Connect**; el URL HTTP del proyecto por sí solo no sirve como cadena de base de datos.

## Seguridad para producción

- Publica el servidor detrás de HTTPS; configura `SECURE_COOKIES=1`.
- Usa `DEMO_SEED=0` al crear la base real y cambia las contraseñas iniciales.
- Restringe el acceso al servidor y protege los respaldos de SQLite.
- Para activar biometría, usa un dominio HTTPS y pide a cada practicante que registre su dispositivo antes de marcar.
- Si cambias archivos del frontend o agregas otros al service worker, incrementa `VERSION` en `public/sw.js` para que los navegadores descarguen la nueva interfaz.

## Pruebas

La suite de humo se ejecuta con:

```bash
npm test
```

El archivo `tests/smoke.test.js` contiene verificaciones del flujo principal. Su comprobación de exportación todavía espera CSV; debe actualizarse para validar el formato `.xlsx` antes de usarla como verificación de la exportación actual.

## Estructura principal

```text
├── server.js
├── lib/
│   ├── api.js
│   ├── auth.js
│   ├── db.js
│   ├── seed.js
│   ├── stats.js
│   ├── time.js
│   ├── util.js
│   └── xlsx.js
├── public/
│   ├── index.html
│   ├── app.html
│   ├── css/
│   ├── js/
│   │   ├── views/
│   │   ├── theme.js
│   │   └── webauthn.js
│   ├── icons/
│   ├── manifest.webmanifest
│   └── sw.js
├── tests/smoke.test.js
└── tools/make-icons.ps1
```

Hecho para municipalidades que quieren organizar las prácticas y la asistencia en un solo sistema.

## Historial de versiones

| Versión | Cambios |
|---|---|
| **1.0.6** | La APK apunta al servidor local `http://10.42.26.196:3000`; migra automáticamente las direcciones anteriores (Render y túnel); README actualizado con los pasos para conectar el celular por Wi-Fi. |
| **1.0.5** | La app muestra **Configurar servidor** también cuando el servidor responde errores HTTP (404, 500); migración de la URL guardada al nuevo servidor. |
| **1.0.4** | Recompilación de la APK con el botón **Cambiar servidor** incluido. |
| **1.0.3** | APK apuntando a `https://mdjlo-8uev.onrender.com`; botón **Cambiar servidor** en Configuración y Mi perfil. |

> Cada cambio o eliminación del proyecto debe reflejarse en este README, incluida una entrada en este historial.
