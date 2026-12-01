# Canchas y Eventos: acceso por rol

Los puertos 3003 y 3004 comparten clientes/vitrina, con perfiles y tenants independientes. Conservan el diseño verde de Canchas y violeta de Eventos.

## Personas y permisos

- Administrador: crea turnos o eventos, define capacidad y datos de lugar/fecha/hora, consulta las reservas y abre o cierra inscripciones.
- El administrador no puede crear reservas para otras personas: el formulario se oculta y el servidor rechaza esa acción con HTTP 403.
- Jugador: elige un turno de fútbol 5 y solicita un lugar para sí. No alquila la cancha completa.
- Asistente: elige un evento y reserva su entrada. No incluye pagos.
- Cada persona ve sus solicitudes, sus estados y la opción de cancelar las activas. El servidor toma la identidad de la sesión; no permite suplantarla con un campo del formulario. El detalle no expone participantes ajenos.

La identidad pertenece al cliente. El contrato de la API central y sus garantías de cupos, idempotencia, cola y webhooks se mantienen. Cada cliente tiene su cookie (aula_sesion, canchas_sesion, eventos_sesion), contraseñas con scrypt, sesión HttpOnly/Secure/SameSite y protección CSRF. Las claves del tenant permanecen en el servidor. Las claves de idempotencia de usuarios se separan por participante.

## Cuentas locales

El preparador agrega únicamente las cuentas que faltan, sin cambiar las existentes. En seguridad/local/accesos-locales.txt aparecen las contraseñas bajo estos nombres:

- canchas.admin, canchas.jugador1 y canchas.jugador2.
- eventos.admin, eventos.asistente1 y eventos.asistente2.

Para entrar se usa admin, jugador1/jugador2 o asistente1/asistente2, sin el prefijo del cliente. Los archivos usuarios.json montados en cada contenedor contienen hashes; el archivo de contraseñas en texto no se monta ni se versiona. Las sesiones vencen y se pierden al reiniciar el cliente; las reservas se reconstruyen desde el feed.

## Validación local

Pruebas de Vitrina: 31 aprobadas, sin fallos ni omisiones. Incluyen ambos perfiles, interacción de administrador y usuario, CSRF, identidad de sesión, filtrado de reservas ajenas, rechazo de cancelación ajena, firmas, idempotencia y proyección.

Regresión de Aula: 26 aprobadas, 5 omitidas por requerir Prism, sin fallos. La seguridad común se extrajo a compartido/src/seguridad-personas.js y Aula conserva su interfaz anterior.

En Docker, el CI levanta todo con `node scripts/sistema.js demo` desde volúmenes vacíos: para comprobar que Canchas y Eventos leen su feed, `demo` inicia sesión como `admin` en cada uno, así que el login, las cuentas generadas por `preparar` y su montaje en los contenedores quedan probados en cada corrida.

**Pendiente:** la revisión visual del login y de las pantallas de cada rol, con capturas en `docs/final/ensayos/`, como en [Aula por rol](aula-por-rol.md).

Para revisarlas, desde `reserva-cupos`:

```powershell
node scripts/sistema.js preparar
docker compose -f docker-compose.yml -f docker-compose.particiones.yml up -d --build --no-deps --wait --wait-timeout 180 canchas eventos
```

Abrir https://localhost:3003 y https://localhost:3004, recargar con Ctrl+F5. Como admin, crear una actividad; cerrar sesión y entrar como jugador1 o asistente1 para reservar, esperar la confirmación y cancelar. Entrar con la segunda persona y verificar que no ve las reservas de la primera. No se borran volúmenes ni datos existentes.
