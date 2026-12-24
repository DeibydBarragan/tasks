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

La versión de la fase 1 corresponde a `release/phase-1` y llega hasta la migración 00300. La fase 2 añade 00400 a 00700. El desarrollo de fase 3 incorpora 00800 para ordenar por posición e identificador. La acción de movimiento de esta rama requiere esa migración. Confirmar proyecto, respaldo recuperable y versión antes de aplicar cambios. Probar primero en una copia. Una instalación nueva sigue la secuencia completa de su versión. Una actualización solo ejecuta los archivos pendientes. Revisar el [diagnóstico previo](supabase/preflight.sql) y resolver anomalías con el propietario.

En Vercel separar las variables de vista previa y producción. Verificar el commit en CI, aplicar el esquema compatible y comprobar con una cuenta de prueba antes de promover a producción desde main. Revisar acceso, búsquedas, escritura, enfoque, descarga y permisos. Para el cron de avisos seguir [cron.sql](supabase/cron.sql). Validar entrega real en un dispositivo suscrito y observar un ciclo diario. Ante errores detener el programador afectado y conservar la cola. Con la papelera activa, evitar volver a una aplicación que elimine definitivamente las tareas.

## Recuperación y fechas

En Ajustes se puede confirmar la zona del dispositivo o indicar otra zona IANA. Se usa UTC como alternativa. La racha conserva el día original de cada finalización. Las sesiones se recortan a la ventana del informe y se dividen por medianoches de la zona elegida.

Descargar el JSON desde Ajustes y guardarlo en un lugar privado. Para restaurar, seleccionar la copia, revisar cantidades y confirmar la importación. Se crean listas separadas con identificadores nuevos. La versión 2 incluye eventos, cadenas, archivo y papelera. La versión 1 permite inferir solo las finalizaciones conservadas. Se omiten las sesiones abiertas, se conservan las preferencias actuales y únicamente se reprograman avisos futuros pendientes. Importar dos veces el mismo archivo en la misma cuenta conserva una sola importación. El lector acepta hasta 32 MiB y el alojamiento puede imponer límites menores.

Ensayar en una cuenta de prueba, volver a exportar y comparar contenidos por título, relaciones, sesiones cerradas y eventos. Probar también la restauración desde la papelera. La retención predeterminada es de 30 días, configurable entre 1 y 365. El vaciado manual requiere confirmación. La purga automática queda desactivada al instalar. Solo tras validar la recuperación y la retención en el destino, programar una ejecución diaria privilegiada de `select public.purge_expired_tasks()` y revisar el número de filas eliminadas. La purga conserva la actividad histórica sin referencia a la tarea.
