# Tasks · Operación de las fases 1 y 2

## Verificar en un entorno local desechable

Usar Node 22, npm y Docker en modo Linux. Los puertos 54321 y 54322 deben pertenecer al entorno de prueba de Tasks. Usar una pila local dedicada sin usuarios reales. Las pruebas crean cuentas temporales y procesan la cola local con un transporte simulado.

```sh
npm ci
npm run lint
npx next typegen
npm run typecheck
npm test
npm run test:upgrade
npm run db:local
npm run db:types -- --check
npx playwright install chromium
npm run verify:local
```

El script de verificación obtiene las claves efímeras de la CLI local y rechaza otro origen. Compila con la URL local y ejecuta Playwright en 127.0.0.1, puerto 3317. Volver a compilar en cada entorno con sus propias variables. La prueba de actualización usa PostgreSQL 16 aislado sin red y la de integración usa Supabase local con Auth y PostgREST. El flujo de CI se encuentra en [phase1.yml](../.github/workflows/phase1.yml).

## Instalación y migración

1. En una base nueva aplicar en orden los archivos correspondientes a la versión de [migrations](migrations). La primera migración reúne el esquema anterior y las tablas y preferencias de notificaciones. Los archivos SQL anteriores en este directorio quedan como referencia para la prueba de actualización.
2. En una base existente, comprobar primero que el esquema coincide con la migración inicial, incluyendo checklist, estimación, sesiones, recordatorios y preferencias. Confirmar respaldo recuperable y ensayar la restauración en otra instancia. Registrar la migración inicial como aplicada únicamente si se verificó la equivalencia. No ejecutar un reinicio de base en un entorno con datos reales.
3. Ejecutar [preflight.sql](preflight.sql) en una copia autorizada. Examinar cada resultado, guardar originales, resolver duplicados y relaciones ambiguas con su propietario y repetir la comprobación. Las migraciones se detienen ante sesiones o cadenas incoherentes. Nunca elegir una sesión para descartar automáticamente.
4. Aplicar en orden integridad, lecturas y entregas para la fase 1. Para la fase 2 continuar con propiedad y eventos, cadenas y papelera, filtros y recuperación. La rama de fase 3 añade orden relativo (00800), matriz y selectores (00900), continuación del enfoque (01000), contadores filtrados (212341), políticas y rutas de búsqueda (212511) y movimientos acotados con salto de sucesoras completadas (212745). Para la fase 4 continuar con task_schedule, reminder_anchor, task_focus_totals, weekly_planning y focus_segments. Aplicar cada archivo dentro de una transacción. Confirmar que PostgREST reconoce las funciones nuevas. Publicar el servidor y la interfaz juntos. Recargar pestañas antiguas para evitar que llamen las acciones anteriores.
5. Verificar en una cuenta de prueba paginación, copia, edición cancelada, cambio de enfoque y permisos. Ante una discrepancia detener el flujo afectado, preservar la cola y comparar con la copia. Conservar las tablas nuevas durante la reversión de aplicación. No reactivar el antiguo cron ni reponer una copia encima de escrituras más recientes.

## Avisos y despliegue

Configurar en el alojamiento `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_VAPID_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `SUPABASE_SERVICE_ROLE_KEY` y `CRON_SECRET`. Las tres claves privadas y el asunto VAPID pertenecen al servidor. Rotar cualquier secreto que se haya incluido en una URL. Mantener un solo programador.

El equipo de Vercel usa Hobby. Se ha retirado el cron de Vercel por sus [límites de frecuencia](https://vercel.com/docs/schedules/cron-jobs/usage-and-pricing). Configurar una única ejecución cada cinco minutos con [Supabase Cron](cron.sql) tras verificar el host y guardar el secreto en Vault. El endpoint GET `/api/cron/reminders` exige [Authorization con Bearer](https://vercel.com/docs/schedules/cron-jobs/manage-cron-jobs). Nunca enviar el valor en parámetros. Comprobar 401 sin credenciales y 200 con credenciales en ensayo.

El proceso separa entregas por dispositivo, resumen diario desde las 08:00 locales, limpieza y reintentos dentro de una ejecución. Si falta una zona válida se usa UTC. Las reservas caducan a los dos minutos. Los fallos transitorios se reintentan tras 5, 10, 20 y 40 minutos. Los estados 404 y 410 retiran suscripciones. Se aíslan los fallos permanentes. El control de duplicados usa una reserva y una etiqueta estable en el navegador. Una caída después del envío externo y antes de confirmarlo puede repetir la entrega. El indicador de envío refleja aceptación del proveedor y no acredita lectura por el usuario.

Observar durante un ciclo diario los eventos de rechazo, el informe del cron, `maxDelaySeconds`, fallos definitivos y reservas vencidas. Revisar la cola con permisos administrativos sin exponer claves ni contenidos. Verificar preferencias, horario silencioso y estado de la tarea antes de interpretar una demora.

```sql
select state, count(*), min(available_at) as oldest
from tasks_private.deliveries group by state;
```

## Contrato de copia v2

`GET /api/export` requiere sesión. La respuesta JSON contiene app, versión, momento de corte, idioma, preferencias, conteos y siete colecciones, incluidas las de eventos, cadenas y pertenencias. Cada tarea incluye checklist y referencias de cadena. Los IDs de tareas y listas relacionan sesiones y recordatorios. La descarga de Ajustes añade el tema del navegador y comprueba el tamaño de las colecciones. No incluye claves, suscripciones, credenciales ni la cola interna. Las partes temporales solo son legibles por el propietario durante 15 minutos y se retiran al terminar o en limpieza posterior. Una recepción interrumpida debe descartarse. El lector acepta v1 y v2. Consultar [recuperación](../README.md#recuperación-y-fechas).

## Alcance de las comprobaciones

La batería incluye 2.505 tareas, 2.101 completadas, varias ordenaciones, dos propietarios, fallos de escritura, cambios de cabecera, lecturas fuera de página, veinte inicios de enfoque y dos ejecutores con 250 recordatorios, 25 vencidas y dos dispositivos. Incluye reintentos, reserva caducada, preferencias, dispositivo inválido, copias incompletas y flujo de navegador. Las cuentas y los datos son sintéticos. El despliegue, las claves reales, el coste del proveedor y la llegada de mensajes a dispositivos físicos se verifican por separado.

## Comprobaciones de la fase 4

Revisar los resultados de `preflight.sql` antes de migrar. La actualización rechaza duraciones antiguas inconsistentes. No se recortan sesiones largas. Confirmar que las tareas sin fecha permanecen sin plan, que los avisos previos siguen siendo absolutos y que las sesiones históricas conservan la duración en un tramo. Ensayar con una cuenta aislada el cambio de semana, la pausa entre pestañas, la recuperación del temporizador y la exportación de un trabajo que cruce medianoche.

La tabla privada `tasks_private.focus_history` conserva el estado anterior de cada sesión modificada o eliminada, incluidas sus notas. No se expone al cliente ni se incluye en la copia personal. El borrado de la cuenta elimina ese historial. No hay una purga automática por antigüedad.
