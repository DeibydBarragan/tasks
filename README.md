# Tasks

Aplicación personal de tareas, cadenas, rachas y registro de enfoque. Next.js App Router renderiza las páginas en `app/`. Los componentes en `components/` llaman a acciones de servidor en `actions/` y rutas en `app/api/`. Supabase Auth mantiene la sesión. PostgreSQL aplica las políticas de propietario y ejecuta las operaciones transaccionales.

## Desarrollo

Requiere Node 22, npm y Docker con contenedores Linux. Desde una copia limpia, preparar una instancia de prueba exclusiva.

```sh
npm ci
npm run db:local
npx --yes supabase@3.8.0 status
```

Copiar [.env.example](.env.example) a `.env.local`. Usar la URL y clave pública de la instancia local y `http://localhost:3000` como NEXT_PUBLIC_SITE_URL. Configurar las redirecciones de autenticación para el entorno correspondiente. Ejecutar `npm run dev`. Mantener las claves de administración y los secretos del servidor fuera del repositorio y del navegador.

Para probar avisos, generar un par VAPID con `npx web-push generate-vapid-keys`. Usar la parte pública como NEXT_PUBLIC_VAPID_KEY y la privada como VAPID_PRIVATE_KEY. Configurar VAPID_SUBJECT con un contacto mailto válido, SUPABASE_SERVICE_ROLE_KEY con la clave privada de la instancia y CRON_SECRET con un secreto aleatorio independiente. En instalaciones existentes conservar el par que firmó las suscripciones.

## Comprobaciones

Seguir la [guía de operación](supabase/README.md). El flujo local incluye lint, generación de tipos de rutas, TypeScript, Vitest, comparación de esquemas con PostgreSQL aislado, integración, compilación y Chromium. La prueba de navegador utiliza el puerto 3317. Al terminar, `npx --yes supabase@3.8.0 stop` conserva los datos locales.

Tras modificar el esquema, aplicar las migraciones en local, ejecutar `npm run db:types` y revisar [los tipos generados](lib/database.types.ts). Los modelos de presentación se mantienen en [lib/types.ts](lib/types.ts). CI comprueba la generación con `npm run db:types -- --check`.

## Migración y despliegue

La versión de la fase 1 corresponde a `release/phase-1` y llega hasta la migración 00300. La fase 2 añade 00400 a 00700. La fase 3 requiere 00800 para ordenar por posición, 00900 para matriz y selectores, y 01000 para continuar el enfoque. Mantener estas tres migraciones fuera de la publicación de la fase 2. Confirmar proyecto, respaldo recuperable y versión antes de aplicar cambios. Probar primero en una copia. Una instalación nueva sigue la secuencia completa de su versión. Una actualización solo ejecuta los archivos pendientes. Revisar el [diagnóstico previo](supabase/preflight.sql) y resolver anomalías con el propietario.

En Vercel separar las variables de vista previa y producción. Verificar el commit en CI, aplicar el esquema compatible y comprobar con una cuenta de prueba antes de promover a producción desde main. Revisar acceso, búsquedas, escritura, enfoque, descarga y permisos. Para el cron de avisos seguir [cron.sql](supabase/cron.sql). Validar entrega real en un dispositivo suscrito y observar un ciclo diario. Ante errores detener el programador afectado y conservar la cola. Con la papelera activa, evitar volver a una aplicación que elimine definitivamente las tareas.

## Planificación y tiempo registrado

La rama de la fase 4 añade las migraciones `task_schedule`, `reminder_anchor`, `task_focus_totals`, `weekly_planning` y `focus_segments` después de la última de la fase 3 (`bounded_task_moves`). Antes de migrar, comprobar si hay horas antiguas sin fecha o fuera del formato HH:mm. La restricción de integridad detiene la actualización si encuentra esos datos. Ensayar primero con una copia y revisar el resultado del diagnóstico previo.

En Hoy, Próximos y Calendario, crear una tarea desde una fecha rellena el plan. El vencimiento se elige por separado. La migración copia los plazos existentes al plan con origen `legacy_due`. Una copia sin campos de planificación se importa con esa misma regla. Un plan guardado explícitamente como vacío permanece vacío.

Los avisos antiguos conservan su instante. Un aviso relativo usa la zona del perfil y una anticipación en minutos. Sin hora explícita, la referencia del plan es 09:00 y la del plazo es 23:59. El vencimiento sin hora sigue vigente hasta el fin del día. Al posponer se mueve el plan y se conservan el plazo y sus avisos.

En Enfoque → Semana, desplegar «Estimación y tiempo real». La columna semanal incluye solo la parte de las sesiones cerradas que cae en la semana elegida. La diferencia compara toda la duración cerrada de la tarea con su estimación positiva. El tiempo libre y las sesiones en curso se indican aparte.

### Agenda semanal

Abrir «Agenda semanal» desde Próximos, Calendario o Enfoque → Semana. Seleccionar una columna para crear un bloque o elegir «Nuevo bloque». Al elegir una tarea se propone la duración estimada, editable en minutos. El máximo por bloque es de siete días. Para cambiar la hora, arrastrar el bloque. Para ajustar su duración, arrastrar el borde inferior. Ambas acciones abren el formulario de confirmación, también disponible con teclado y en móvil. En caso de solape se puede corregir el horario o confirmarlo.

La vista usa el próximo bloque pendiente como referencia del plan. En el editor de tareas se puede mover ese bloque o todos los pendientes. Los bloques conservan el instante y la zona de creación o modificación. Al cambiar de zona se muestran en el horario del perfil.

«Disponibilidad» permite elegir el primer día de la semana, las horas de cada día y una excepción en la semana visible. El valor inicial es de ocho horas de lunes a viernes. La carga suma los bloques de trabajo y las estimaciones de tareas planificadas sin bloque. En los solapes se contabiliza cada compromiso. El esfuerzo sin distribuir es la parte de las estimaciones que todavía no tiene bloque. Se muestra aparte. La carga es alta desde el 80 % hasta el 100 %. Se indica sobrecarga al superar el 100 %.

### Sesiones y descansos

Desde «Enfocarme» se puede elegir cronómetro, 25/5, 50/10, cuenta regresiva u objetivo basado en la estimación. El aviso de sesión larga se configura en minutos al empezar. Al abrir el reloj aparecen los controles para pausar, reanudar, terminar el tramo, continuar o descartar. Al concluir el descanso, el siguiente tramo de trabajo requiere una acción explícita. La pausa conserva la sesión abierta. Las transiciones se comprueban con la versión de la sesión y se reconcilian al volver a la pestaña.

En Enfoque → Semana, abrir una sesión cerrada para editar la nota, reasignarla, corregir límites o añadir tramos. «Dividir sesión» separa la sesión guardada en dos registros en la hora elegida. Solo se suman tramos de trabajo. Las copias incorporan los bloques, excepciones y tramos. La restauración mantiene la configuración semanal de destino y conserva las excepciones existentes en fechas coincidentes.

## Recuperación y fechas

En Ajustes se puede confirmar la zona del dispositivo o indicar otra zona IANA. Se usa UTC como alternativa. La racha conserva el día original de cada finalización. Las sesiones se recortan a la ventana del informe y se dividen por medianoches de la zona elegida.

Descargar el JSON desde Ajustes y guardarlo en un lugar privado. Para restaurar, seleccionar la copia, revisar cantidades y confirmar la importación. Se crean listas separadas con identificadores nuevos. La versión 2 incluye eventos, cadenas, archivo y papelera. La versión 1 permite inferir solo las finalizaciones conservadas. Se omiten las sesiones abiertas, se conservan las preferencias actuales y únicamente se reprograman avisos futuros pendientes. Importar dos veces el mismo archivo en la misma cuenta conserva una sola importación. El lector acepta hasta 32 MiB y el alojamiento puede imponer límites menores.

Ensayar en una cuenta de prueba, volver a exportar y comparar contenidos por título, relaciones, sesiones cerradas y eventos. Probar también la restauración desde la papelera. La retención predeterminada es de 30 días, configurable entre 1 y 365. El vaciado manual requiere confirmación. La purga automática queda desactivada al instalar. Solo tras validar la recuperación y la retención en el destino, programar una ejecución diaria privilegiada de `select public.purge_expired_tasks()` y revisar el número de filas eliminadas. La purga conserva la actividad histórica sin referencia a la tarea.

## Medición local de las vistas

Con Supabase local activo, ejecutar `npm run measure:local`. El script utiliza una cuenta temporal, crea tareas sintéticas, mide las respuestas de PostgREST y elimina la cuenta al terminar. Para repetir solo la matriz usar `npm run measure:local -- --matrix-only`. Cada serie descarta un calentamiento y toma el percentil 95 de 20 ejecuciones. Los bytes corresponden al JSON serializado antes de comprimir. Cada muestra usa una cuenta con tareas pendientes repartidas entre cuatro cuadrantes, sin cadenas.

| Tareas | Carga completa previa, llamadas | Bytes previos | p95 previo | Matriz inicial, llamadas | Bytes matriz | p95 matriz | p95 selector |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 50 | 1 | 28.295 | 16,2 ms | 1 | 28.764 | 9,7 ms | 5,7 ms |
| 500 | 3 | 282.784 | 72 ms | 1 | 45.666 | 15,8 ms | 6,8 ms |
| 5.000 | 25 | 2.837.036 | 3.339,2 ms | 1 | 45.678 | 63,5 ms | 5,7 ms |

El caso previo reproduce la descarga de todas las tareas en páginas de 200. La nueva consulta calcula los totales completos y entrega las primeras 20 coincidencias por cuadrante más su contexto. El selector obtiene 30 filas y una adicional para detectar si quedan más resultados. Las cifras miden exclusivamente la primera carga de datos en local. El contenido de las tareas, la longitud de las cadenas, la latencia de producción y el renderizado del navegador pueden cambiar el resultado.

### Renderizado de la matriz y autenticación

Con Supabase local activo, `npm run measure:local -- --render` compila la aplicación en modo producción y sirve la página autenticada en un puerto temporal de la interfaz local. La prueba mide 20 cargas completas de HTML después de una de calentamiento por volumen. Comprueba en cada carga que se hacen dos solicitudes de usuario (primero el proxy, después el renderizado compartido), una de perfil y una de matriz. El registro de diagnóstico se limita al proceso de prueba.

| Tareas | p95 de autenticación del proxy | p95 de autenticación del renderizado | p95 hasta recibir el HTML |
| ---: | ---: | ---: | ---: |
| 50 | 4,5 ms | 4,6 ms | 71 ms |
| 500 | 4,7 ms | 4,4 ms | 80,8 ms |
| 5.000 | 4,5 ms | 5,8 ms | 127,7 ms |

Los tiempos de autenticación llegan hasta las cabeceras de Supabase. El total incluye todas las consultas y la transferencia del documento. La hidratación, el pintado y las actualizaciones de React en el navegador quedan fuera de esta medición.

### Idioma de los avisos

Cada navegador guarda en Cache Storage solo las etiquetas traducidas para los avisos. Al cambiar el idioma se actualizan también los textos que utiliza el trabajador de servicio con las pestañas cerradas. Si el almacenamiento está bloqueado o aún no se ha abierto esta versión, el aviso conserva el texto en español enviado por el servidor.

### Verificación de la fase 3

La aplicación organiza los flujos en `features/tasks`, `features/chains`, `features/focus`, `features/calendar`, `features/notifications`, `features/lists` y `features/analytics`. Los controles comunes están en `components/ui`. Los diccionarios por módulo se comprueban al ejecutar TypeScript.

- `npm run verify:local` ejecuta integración, compilación y recorridos de Chromium con Supabase local. Las cuentas y fechas son de prueba. Los recorridos táctiles emulan una pantalla de 390 × 844.
- `npm run measure:local -- --render` comprueba además la separación entre autenticación del proxy y del renderizado en Hoy, Próximos, Tareas, Calendario, las tres rutas de enfoque y Ajustes. En Ajustes verifica que el documento inicial no descargue tareas, opciones ni papelera. La recuperación se carga al abrirla.
- `node scripts/measure-cards.mjs` requiere Chromium de Playwright y acceso al commit local `809bd40`. Monta ambas matrices en React de producción con la misma distribución sintética. El contador sustituye el cuerpo de las tarjetas y se omiten los controles auxiliares. Se miden las invocaciones iniciales solicitadas por la matriz. El ensayo excluye el coste de pintar las tarjetas y la hidratación.
- `npm run measure:local -- --plans` ejecuta EXPLAIN ANALYZE con el rol autenticado y 5.000 tareas distribuidas en 365 fechas. Evalúa las consultas de acceso a filas. El optimizador local eligió `task_active` para el día, `tasks_user_due_date_idx` para el intervalo de calendario, `tasks_active_order` para el vecino y la clave primaria para las opciones por ID. Los planes pueden variar según la distribución y el número de propietarios.

| Tareas | Tarjetas iniciales en fase 2 | Tarjetas iniciales en fase 3 |
| ---: | ---: | ---: |
| 50 | 50 | 50 |
| 500 | 500 | 80 |
| 5.000 | 5.000 | 80 |

El temporizador comunica únicamente una señal de cambio entre pestañas. Cada pestaña visible lee su sesión autenticada al recibirla, al recuperar visibilidad y cada 90 segundos. Se conserva este mecanismo para evitar publicar los detalles de las sesiones por Realtime. El coste es una demora de hasta un intervalo para detectar cambios en otro dispositivo si la pestaña sigue visible y conectada.

La ordenación local usa los mismos desempates del cursor de PostgreSQL. El título se compara en minúsculas según la configuración del entorno de prueba. Revisar la equivalencia si cambia la configuración regional de la base. Los filtros por lista cuentan todas las pendientes que coinciden con la búsqueda y el intervalo, independientemente de la página. Las tareas de contexto no aportan progreso ni horas a la selección. Los controles de orden y Alt + flechas se limitan al mismo estado y grupo del criterio seleccionado.
