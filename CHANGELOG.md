# Cambios de Tasks

## Fase 3 · Verificada localmente el 24 de diciembre de 2026

- El temporizador sigue activo entre rutas, comparte controles con Hoy y respeta la sesión libre. Al terminar una tarea puede avanzar a la siguiente pendiente de la cadena.
- Lista, Tablero y Flujos comparten selección. La matriz pagina por cuadrante y los selectores buscan por páginas. El calendario incluye los días adyacentes que aparecen en la cuadrícula.
- Los cambios de estado, los pasos y la acción de deshacer comprueban la versión. Un conflicto de edición conserva el borrador y ofrece recargar o reaplicar.
- Los controles de orden admiten teclado y entrada táctil. El movimiento intenta una sola escritura y limita la renumeración al tramo afectado.
- Se separaron módulos de interfaz, validación y traducción. El idioma del navegador se aplica también a los avisos disponibles sin pestañas abiertas.

### Validación

Windows, Next.js 16.3.6, Supabase local y Chromium de Playwright. Pasaron 35 pruebas unitarias y de componentes, 21 de integración y 8 de navegador. Se comprobaron la instalación limpia, la actualización, el aislamiento entre cuentas, el acceso anónimo y las 14 migraciones. El diagnóstico local de Supabase terminó sin avisos.

La comparación con la fase 2 se reproduce con las instrucciones del README. Para 5.000 tareas sintéticas, la matriz solicitó 80 tarjetas en el primer renderizado y una sola petición de datos para los cuatro cuadrantes. Las pruebas táctiles se ejecutaron en emulación. Los avisos se probaron con transporte simulado.

La publicación en producción requiere completar las migraciones pendientes en el proyecto autorizado. La copia de seguridad sigue en la versión 2. Estos cambios no modifican su formato.
