# Canchas y Eventos: interfaz de gestión

Los clientes de los puertos 3003 y 3004 usan `clientes/vitrina/` con perfiles separados. El rediseño toma de Aula la tipografía, las tarjetas, el espacio y los mensajes en lenguaje de usuario; mantiene la configuración, el aislamiento por tenant, los endpoints y las firmas existentes.

- **Canchas:** turnos de fútbol 5, cancha/fecha/hora, lugares para jugar y jugadores. Identidad verde con una ilustración de cancha realizada en CSS.
- **Eventos:** lugar/fecha/hora, entradas y asistentes. Identidad violeta con una ilustración de entrada realizada en CSS.
- Resumen de actividades, lugares disponibles y confirmaciones; búsqueda por nombre/lugar y filtros de disponibilidad.
- Detalle con alta de reserva, resultado pendiente/confirmado/rechazado/cancelado, cierre y reapertura de inscripciones. Sin disponibilidad no se ofrecen nuevas reservas desde el formulario.
- Las listas permiten ver todas las reservas en tandas de 50; no quedan ocultas detrás de un límite de 100.
- Un reintento para la misma actividad y persona conserva la clave en memoria durante esta sesión de página. Al cambiar de actividad, la solicitud en vuelo conserva su destino original. No se promete persistencia de la clave al recargar la página.
- Actividad reciente en lenguaje de usuario. Los datos de integración y consulta por identificador quedan en un panel desplegable.
- Son paneles del organizador, como antes: este cambio no incorpora login, roles, pagos ni una base propia.

## Comprobaciones

`npm test --prefix reserva-cupos/clientes/vitrina`: **25 aprobadas, 0 fallidas, 0 omitidas**. Incluye ocho pruebas de interacción con jsdom (solo desarrollo), además de las rutas, firmas, política CSP, metadata y proyección existentes. Se verificaron sintaxis y ausencia de espacios finales.

La herramienta del navegador falló antes de poder mostrar la vista previa. La revisión visual y la operación con los contenedores del equipo siguen pendientes; las pruebas del DOM no sustituyen esa revisión.

Desde `reserva-cupos`:

```powershell
docker compose -f docker-compose.yml -f docker-compose.particiones.yml up -d --build --no-deps --wait --wait-timeout 180 canchas eventos
```

Abrir https://localhost:3003 y https://localhost:3004 y recargar con Ctrl+F5. En cada cliente: crear una actividad con sus campos de dominio, reservar una persona, esperar la confirmación, cancelar, comprobar filtros, cerrar/reabrir y revisar una ventana angosta. Las actividades de prueba permanecen en el tenant; no se borran volúmenes.
