# Cambios de Tasks

## Fase 4 · Verificada localmente

- Las tareas tienen plan y vencimiento independientes. Hoy separa planes atrasados y plazos vencidos. Próximos y Calendario muestran ambos hitos y cuentan una sola vez cada tarea en una misma fecha.
- Los recordatorios pueden tener una fecha fija o anticiparse al plan o al plazo. La exportación y restauración conservan esa elección.
- La vista semanal de enfoque muestra el tiempo del periodo, el acumulado por tarea y la diferencia frente a la estimación.
- La agenda semanal permite crear, arrastrar y redimensionar bloques de trabajo y descansos. Incluye edición con teclado, aviso de solapes y movimiento de uno o varios bloques.
- Agenda, Próximos y Calendario muestran la carga diaria según la disponibilidad y las excepciones que elija el usuario. La vista semanal y los informes comparten el inicio de semana.
- Enfoque incorpora pausas persistentes, edición de tramos, división, notas y reasignación de sesiones. El cronómetro y los modos 25/5, 50/10, cuenta regresiva y objetivo estimado comparten un único reloj activo por cuenta.
- Los informes, las comparaciones y las copias distinguen trabajo, pausas y descansos. Las sesiones antiguas pasan a tener un tramo y conservan su duración registrada.

### Validación

Pasaron 47 pruebas unitarias y de componentes, 27 de integración y 10 recorridos de Chromium. El ensayo de actualización comparó los esquemas de instalación limpia y actualización con las 19 migraciones. El diagnóstico local de Supabase no detectó incidencias. La prueba de cierre mantuvo el aviso de entrega del viernes al pasar dos bloques de lunes a martes. El trabajo registrado sumó dos horas después de excluir una pausa de diez minutos.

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
