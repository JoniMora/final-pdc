# Operación

Cómo levantar el entorno, entrar a cada componente y operarlo. Todos los comandos se corren desde la carpeta `reserva-cupos` y son los mismos en bash, zsh, PowerShell y la terminal de IntelliJ: el entorno se opera con `node scripts/sistema.js <acción>`. Para verificarlo, ver [pruebas](pruebas.md).

## Requisitos

- Git.
- Docker Desktop iniciado, utilizando contenedores Linux, con Docker Compose 2.17 o superior.
- Node.js 22 o superior (scripts de preparación, operación y pruebas).
- OpenSSL. En macOS y Linux viene instalado; en Windows sirve el que trae Git (el script lo busca solo) o se indica con `OPENSSL=<ruta>`.
- Puertos locales 3000, 3001, 3002, 3003, 3004, 8080, 9090 y 15672 disponibles.

## Levantar todo con un comando

```shell
git clone https://github.com/JoniMora/final-pdc.git
cd final-pdc/reserva-cupos
node scripts/sistema.js demo                    # una partición de comandos
node scripts/sistema.js demo --particiones 4    # cuatro, como las pruebas de la Entrega 6
```

Desde volúmenes vacíos o sobre una instalación existente: genera lo que falte en `seguridad/local/`, construye y levanta todo, configura la réplica y la contraseña de Grafana, crea un tenant para la demo (su clave queda en `seguridad/local/tenant-demo.key`) y los de Canchas y Eventos, y comprueba que la API, los tres clientes, la replicación semisincrónica, las particiones y Prometheus respondan. Termina con **"Listo para la demo"**. No borra volúmenes y se puede repetir. Es lo que corre el CI en cada PR.

La primera vez después de abrir Docker puede tardar varios minutos: compila las imágenes y RabbitMQ arranca lento. El comando espera hasta 30 minutos el arranque completo.

Para el código de una entrega anterior, `git checkout <tag>` (ver la [tabla de entregas](../README.md#entregas)) y seguir el README de ese tag.

### Paso a paso

`demo` encadena estos pasos, que también se pueden correr por separado:

```shell
node scripts/sistema.js preparar     # CA, certificados, identidades, clave del operador y de Grafana (una vez)
node scripts/sistema.js levantar     # construye y arranca todo, configura la réplica y Grafana
node scripts/sistema.js estado       # contenedores y replicación
```

- **`preparar`** genera en `seguridad/local/` (excluido de Git) la CA de desarrollo, un certificado por servicio, las cuentas de Aula, Canchas y Eventos con contraseñas aleatorias, la clave del operador y la contraseña del administrador de Grafana. Las credenciales quedan en `seguridad/local/accesos-locales.txt`. Es repetible: no reemplaza lo que ya existe. Sin este paso el entorno no arranca, porque cada certificado se monta como un archivo que tiene que existir.
- **`levantar`** espera a que cada servicio esté healthy, configura la réplica con TLS (una vez por instalación) y fija la contraseña del admin de Grafana (también en un volumen anterior, que tenía la de fábrica).
- **Cuatro particiones** de comandos (lo que usan las pruebas de la Entrega 6): `node scripts/verificar-e6.js levantar`. Para volver a una basta con `node scripts/sistema.js levantar`: el relay desenlaza las colas sobrantes y reenvía sus comandos pendientes a la partición 0 antes de publicar.
- **Volúmenes de una entrega anterior:** una instalación de la Entrega 5 o posterior conserva sus volúmenes. Una de la Entrega 4 o anterior debe eliminarlos con `docker compose down -v`, porque la Entrega 5 cambió los scripts iniciales de las bases.

## Accesos

| Qué | Dónde |
|---|---|
| API v1 y administración (a través de Traefik) | https://localhost:3000 |
| Aula (e-learning) | https://localhost:3001 |
| Canchas (turnos de fútbol 5) | https://localhost:3003 |
| Eventos (entradas) | https://localhost:3004 |
| Grafana: dashboard "Reserva de cupos" | https://localhost:3002 (usuario `admin`) |
| Prometheus | https://localhost:9090 |
| Panel de Traefik: servicios descubiertos | https://localhost:8080/dashboard/ |
| Administración de RabbitMQ | https://localhost:15672 (demo / demo_local_2026) |

Las cuentas de los clientes y la contraseña de Grafana están en `seguridad/local/accesos-locales.txt`.

Todos usan certificados de la CA local. Desde la terminal, `curl --cacert seguridad/local/ca.crt ...`. Para que el navegador no advierta, confiar en `seguridad/local/ca.crt` desde el administrador de certificados del sistema (en macOS: `sudo security add-trusted-cert -d -r trustRoot -k /Library/Keychains/System.keychain seguridad/local/ca.crt`). Es una CA solo para este entorno y su clave privada no sale de `seguridad/local/`.

## Tenants, claves y permisos

Toda ruta `/v1` exige `Authorization: Bearer <clave>`. La base guarda solo el hash SHA-256 de cada clave.

El tenant **Aula** se crea al inicializar MySQL, con su webhook (`https://aula:3001/webhooks/reservas`), los cuatro permisos y un límite propio (500/s, ráfaga 1500). Su clave y su secreto de webhook, solo para desarrollo local, están en `docker-compose.yml`. Los de **Canchas** y **Eventos** los crea `demo` (ver [Canchas y Eventos](#canchas-y-eventos)).

Los demás tenants los crea el operador con la API de administración. El atajo:

```shell
CLAVE=$(node scripts/sistema.js tenant "Pruebas de carga" --limite 1000/1000)
LECTOR=$(node scripts/sistema.js tenant "Solo lectura" --scopes lectura,cambios:leer)
```

o directamente:

```shell
curl --cacert seguridad/local/ca.crt -X POST https://localhost:3000/admin/v1/tenants \
  -H "Authorization: Bearer $(cat seguridad/local/admin.key)" -H "Content-Type: application/json" \
  -d '{"nombre":"Mi tenant","scopes":["lectura","reservas:escribir"],"webhook_url":"https://tenant.ejemplo/webhooks"}'
```

La respuesta trae `clave_api` y, si hay webhook, `webhook_secreto`: se muestran una sola vez. Con `PATCH /admin/v1/tenants/{id}` se cambian los permisos, el webhook, el límite o el estado; con `POST /admin/v1/tenants/{id}/rotacion`, la clave (la anterior deja de autenticar en el momento). Una clave de tenant recibe `403` en `/admin`.

| Permiso | Operaciones |
|---|---|
| `actividades:escribir` | `POST /v1/actividades`, `PATCH /v1/actividades/{id}` |
| `reservas:escribir` | `POST /v1/actividades/{id}/reservas`, `POST /v1/reservas/{id}/cancelacion` |
| `lectura` | `GET /v1/actividades/{id}`, `GET /v1/reservas/{id}`, `GET /v1/actividades/{id}/reservas` |
| `cambios:leer` | `GET /v1/cambios` |

## API v1

El contrato completo está en [`openapi.yaml`](../reserva-cupos/contrato/openapi.yaml) (1.3.0), publicado en [GitHub Pages](https://jonimora.github.io/final-pdc/). Resumen:

| Método y ruta | Respuestas |
|---|---|
| `POST /v1/actividades` | `201` + `Location` · `400` · `401` · `403` · `415` · `429` |
| `GET /v1/actividades/{id}` | `200` · `400` · `404` |
| `PATCH /v1/actividades/{id}` (`{"estado":"cerrada"}`) | `200` · `400` · `404` · `415` |
| `POST /v1/actividades/{id}/reservas` (exige `Idempotency-Key`) | `202` + `Location` + `Retry-After` · `200` repetición · `409` · `422` |
| `GET /v1/reservas/{id}` | `200` (+ `Retry-After` si está pendiente) · `400` · `404` |
| `POST /v1/reservas/{id}/cancelacion` | `202` + `Location` · `200` ya cancelada · `409` rechazada o fallida |
| `GET /v1/actividades/{id}/reservas?estado=&cursor=&limite=` | `200` · `400` |
| `GET /v1/cambios?desde=&limite=` | `200` · `400` |

Todas las operaciones de `/v1` pueden responder además `401` (clave inválida), `403` (falta el permiso) y `429` (límite de tasa, con `Retry-After`). Los errores son `application/problem+json` (RFC 9457). Una solicitud que no cumple el contrato responde `400` (o `405`/`415`) antes de llegar a la ruta. Si MySQL o Redis no responden, `503` con `Retry-After`. Un recurso de otro tenant responde `404`, igual que uno inexistente.

## Clientes de referencia

### Aula

https://localhost:3001: iniciar sesión con un usuario de `accesos-locales.txt`.

- **admin** (administrador): crea materias, inscribe a cualquier alumno, ve todas las inscripciones y el estado de la reconciliación (`GET/POST /reconciliacion`).
- **alumno1**, **alumno2** (alumno): se inscriben a sí mismos (el participante sale de la sesión), ven y cancelan solo lo propio. Una reserva ajena responde `404`.

La sesión dura una hora, vive en memoria de Aula (reiniciarla obliga a volver a entrar) y viaja en una cookie `HttpOnly; Secure; SameSite=Strict`. Cada escritura exige el token CSRF de la sesión. Diez contraseñas incorrectas desde una IP bloquean el login de esa IP durante 15 minutos; los logins correctos no cuentan. Las identidades se administran en `seguridad/local/usuarios.json` (solo hashes; `hashPassword` de `clientes/aula/src/seguridad.js` genera uno nuevo).

**Contingencia.** Si `aula-db` no responde, `/materias` responde con `X-Aula-Modo: contingencia` y un catálogo armado desde el feed; las inscripciones siguen yendo a la API y el login sigue funcionando. Un ciclo de reconciliación lee `/v1/cambios` desde `punto_control.ultima_secuencia_feed` (cada 30 s en modo normal, cada 5 s en degradado) y aplica cada instantánea si su versión es mayor, en la misma transacción que el punto de control. Detalle de las pantallas por rol: [Aula por rol](final/aula-por-rol.md).

### Canchas y Eventos

**Canchas** (https://localhost:3003) y **Eventos** (https://localhost:3004) son dos organizaciones más, cada una con su tenant, para mostrar que el servicio es multi-tenant. Es un mismo cliente liviano ([`clientes/vitrina`](../reserva-cupos/clientes/vitrina/src/server.js)) con dos perfiles (`VITRINA_PERFIL`): cambian el vocabulario (turnos y jugadores, eventos y asistentes), los colores y los datos de dominio, que van en `metadata` (cancha, lugar, fecha, hora) y el servicio guarda sin interpretar.

- **Tenant propio**, creado por `node scripts/sistema.js demo` con la API de administración: su clave, su secreto de webhook y su límite de tasa (Canchas 500 por segundo; Eventos 20, para mostrar que un tenant saturado no frena a los otros). Las credenciales quedan en `seguridad/local/canchas/` y `seguridad/local/eventos/`, que cada contenedor monta en solo lectura; no están en el Compose.
- **Sin base propia:** arma su vista en memoria con el feed `/v1/cambios` (cada 2 s, desde su punto de control) y la mantiene al día con los webhooks firmados, que verifica con el mismo código que Aula ([`compartido/src/firma-webhook.js`](../reserva-cupos/compartido/src/firma-webhook.js)). Si se reinicia, la reconstruye desde el feed. La contingencia con base local la muestra Aula.
- **Personas y roles propios:** cada cliente tiene sus cuentas (`usuarios.json` con hashes scrypt, que `preparar` genera en `seguridad/local/canchas/` y `seguridad/local/eventos/`; las contraseñas quedan en `accesos-locales.txt` como `canchas.admin`, `canchas.jugador1`, `eventos.asistente1`…), su cookie de sesión (`canchas_sesion`, `eventos_sesion`) y CSRF, con el mismo código que Aula ([`compartido/src/seguridad-personas.js`](../reserva-cupos/compartido/src/seguridad-personas.js)). Para entrar se usa el nombre sin el prefijo (`admin`, `jugador1`, `asistente1`).
  - El **administrador** crea actividades, abre y cierra la inscripción, ve todas las reservas y los webhooks que recibe, incluidos los rechazados por firma inválida. No reserva por otros: el servidor responde `403`.
  - El **jugador** (Canchas) o el **asistente** (Eventos) reserva solo para sí, porque el participante sale de la sesión, y ve y cancela solo sus reservas. Cada intento lleva una `Idempotency-Key` que se repite al reintentar.
- **Consultar una referencia** consulta la API: la actividad de otro tenant responde `404`.

Detalle de las pantallas: [Canchas y Eventos por rol](final/canchas-eventos-interfaz.md). En Grafana, los paneles **"Por tenant"** muestran las solicitudes por código y los webhooks por resultado de cada tenant, con su nombre (`pdc_tenant_solicitudes_total`, `pdc_webhook_tenant_total`).

## Escalar la API

Traefik encuentra cada instancia de la API por sus etiquetas, a través del proxy del socket:

```shell
docker compose up -d --scale api=3 --no-recreate api
pruebas/descubrimiento/instancias.sh --esperar 3
for i in $(seq 1 9); do curl -s --cacert seguridad/local/ca.crt https://localhost:3000/health; echo; done
```

Cada respuesta trae `X-Instancia`, el contenedor que la atendió. Traefik le habla a cada instancia por HTTPS y verifica que su certificado sea `api`. Si una instancia muere con solicitudes en curso, Traefik responde `502`/`504` en 15 s como máximo y el cliente reintenta con la misma `Idempotency-Key`. Para volver a una instancia: `docker compose up -d --scale api=1 api`.

## Si se cae el primario

```shell
node scripts/sistema.js failover      # promueve la réplica y mide cuándo vuelve la escritura
node scripts/sistema.js restaurar     # vuelve a primario + réplica: BORRA los datos (pide confirmación)
```

`failover` detiene el primario si sigue en marcha (para que no haya dos), espera a que la réplica aplique todo lo que recibió, la promueve, le da el alias `mysql-primary` y prueba una escritura por la API hasta que responde 201: informa cuánto tardó desde el failover y desde la caída (RTO). Es el mismo procedimiento que el escenario `mysql-primary` de la [matriz de fallos](pruebas.md#matriz-de-fallos) ([`pruebas/fallos/failover.js`](../reserva-cupos/pruebas/fallos/failover.js)). Con la réplica promovida, `demo` y `levantar` se niegan a arrancar y avisan cómo volver.

`restaurar` corre `docker compose down -v` y `demo`: conserva `seguridad/local/` (certificados y claves) y borra las bases. Con `--confirmar` no pregunta.

## Logs, detener y reanudar

```shell
docker compose logs --tail=30 api relay worker notificador aula redis
node scripts/sistema.js detener
node scripts/sistema.js levantar
```

`docker compose ps` muestra `healthy` en cada servicio. El worker, el relay y el notificador exponen `/health` en su puerto interno de métricas (9464), con el mismo formato que el de la API: informa MySQL y RabbitMQ sin bloquearse (`docker compose exec worker node -e "fetch('https://localhost:9464/health').then(r => r.text()).then(console.log)"`). Sin MySQL siguen vivos y lo informan; sin RabbitMQ, el relay reconecta solo y el worker y el notificador se reinician.

`docker compose down` elimina contenedores y redes y conserva los volúmenes. `docker compose down -v` también elimina los datos.

## Problemas frecuentes

- `bind source path does not exist: .../seguridad/local/...`: falta `node scripts/sistema.js preparar`.
- `dependency failed to start: container ... is unhealthy` al levantar: con Docker recién abierto todo arranca lento. Cada servicio tiene 2 minutos de gracia (RabbitMQ, 5; MySQL, 8); si igual pasa, volver a correr el mismo comando: no borra nada y lo que ya está sano no se reinicia.
- `unable to verify the first certificate` o advertencia del navegador: el cliente no confía en `seguridad/local/ca.crt`.
- `401` en todas las rutas: la clave no corresponde a un tenant de esta instalación (por ejemplo, volúmenes de otra entrega o una clave rotada).
- `403 permiso-insuficiente`: la clave no tiene el permiso de esa operación (ver la tabla de permisos).
- `429 limite-de-tasa`: respetar `Retry-After` o pedir al operador un límite mayor para ese tenant.
- Aula responde `503 Identidades no disponibles`: falta `seguridad/local/usuarios.json`.
- Las escrituras tardan diez segundos: la réplica está detenida y el primario espera el tiempo límite semisíncrono.
- `La réplica fue promovida a primario`: después de `failover` o `fallos mysql-primary`, `demo` y `levantar` se niegan a arrancar el primario viejo, que sería un segundo primario. Volver a la topología inicial: `node scripts/sistema.js restaurar` (borra los datos del entorno).
- `503 no-disponible` en todo `/v1` con MySQL sano: Redis no responde (`docker compose ps redis`). La API no sigue sin él: no limitaría por tenant de forma global.
- Grafana rechaza la contraseña de `accesos-locales.txt`: el volumen es anterior; `node scripts/sistema.js grafana` la vuelve a fijar.
- Alguno de los puertos de los [requisitos](#requisitos) está en uso: detener el proceso que lo ocupa.

## Credenciales locales

Exclusivamente para desarrollo local.

- Generadas por `preparar` en `seguridad/local/` (fuera de Git): CA y claves privadas de cada servicio, cuentas de Aula, Canchas y Eventos (`accesos-locales.txt`), clave del operador (`admin.key`; la API recibe solo su hash) y contraseña del admin de Grafana (`grafana-admin.txt`).
- Generadas por `demo` en `seguridad/local/` al crear cada tenant: la clave del tenant de la demo (`tenant-demo.key`) y la clave y el secreto del webhook de Canchas y Eventos (`canchas/`, `eventos/`).
- En el repositorio, como en entregas anteriores: la clave de API y el secreto del webhook de Aula (`docker-compose.yml`), y las contraseñas de MySQL (root, `api_app`, `worker_app`, `relay_app`, `notificador_app`, `admin_app`, `replicador`), RabbitMQ (`demo`), PostgreSQL (`aula_admin`, `aula_app`) y Redis (`Infraestructura/redis/redis.conf`), en `docker-compose.yml` y los scripts iniciales. Las conexiones van cifradas, pero estas contraseñas no son secretas: ver el [informe de amenazas](entrega-5/amenazas.md).
