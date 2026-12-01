# Arquitectura

Qué problema resuelve el servicio, cómo lo resuelve y con qué piezas. Para levantarlo y operarlo, ver [operación](operacion.md); para verificarlo, [pruebas](pruebas.md). El diseño original, con el modelo 4+1, está en el [informe de la Entrega 1](entrega-1/informe.md).

## El problema

Toda actividad con cupo limitado —una materia, un partido de fútbol 5, un asado entre amigos, un turno— vive el mismo momento crítico cuando la demanda llega junta: muchas solicitudes compiten por pocos lugares en el mismo instante (*flash crowd*). El caso local más conocido es la apertura de inscripciones en sistemas como **SIU Guaraní**.

Una implementación síncrona ingenua lee el cupo, lo compara y escribe sobre **la misma fila**: las conexiones se agotan, la latencia crece hasta el timeout, el usuario reintenta y multiplica la carga, y entre la lectura y la escritura se cuelan otras peticiones. El sistema asigna **más lugares de los que existen** (*overbooking*) o registra dos veces a la misma persona.

A ese problema de concurrencia se suma uno de fragilidad: cada organización reimplementa esta lógica sobre su propia base de datos y, si esa base cae, pierde justo en el pico el registro de quién está inscripto.

## La solución

### Un servicio para cualquier dominio: API pública multi-tenant

Cada organización consumidora es un **tenant** que se autentica con su propia clave de API. El dominio se reduce a lo que todos los casos comparten: una **actividad** tiene capacidad y cupos disponibles; una **reserva** asigna un cupo a un **participante**, identificado por un valor opaco del sistema del tenant. Todo lo demás —el nombre de la materia, la cancha del partido, quién lleva el carbón— viaja en un campo `metadata` JSON de hasta 16 KB que el servicio **almacena y devuelve sin interpretar**. Funciona para cualquier dominio porque no conoce ninguno: no hay esquema del consumidor que conocer, sólo un contrato HTTP.

El contrato sigue convenciones difundidas en APIs públicas: versionado en la ruta (`/v1`), errores como *Problem Details* (RFC 9457), `202 Accepted` con `Location` para operaciones asíncronas y cabecera `Idempotency-Key` obligatoria al crear reservas, para que un consumidor que no recibió la respuesta pueda reintentar sin duplicar.

### Nivelación de carga: la decisión contenciosa, de a una

El patrón central es **Queue-Based Load Leveling**. La **admisión** —registrar que un participante *quiere* un cupo— es rápida y paralela: una fila nueva por solicitud, sin contención entre admisiones. La **decisión** —si lo *obtiene*— es contenciosa. Por eso se separan: la API registra la reserva en estado `pendiente` y responde `202`; la decisión la toma un **worker** que consume comandos de RabbitMQ de a uno (`prefetch(1)`) y descuenta el cupo con una única sentencia condicional dentro de una transacción InnoDB:

```sql
UPDATE actividades
   SET cupos_disponibles = cupos_disponibles - 1
 WHERE id = ? AND estado = 'abierta' AND cupos_disponibles > 0;
```

Una fila afectada: la reserva pasa a `confirmada`. Cero filas: pasa a `rechazada`. La garantía de no sobreasignación **la da la base de datos**, no la lógica de aplicación, y se refuerza con `CHECK (cupos_disponibles BETWEEN 0 AND capacidad)` y con privilegios de columna: sólo el usuario MySQL del worker puede modificar el contador de cupos.

Desde la Entrega 6, los comandos se reparten en N colas por hash consistente de la actividad, con un worker exclusivo por cola: las actividades distintas se deciden en paralelo y cada una conserva su orden.

### Un único registro de cambios: outbox transaccional, feed y auditoría

Escribir en una base de datos y además publicar en un broker expone al problema de la **doble escritura**: si el proceso cae entre ambas operaciones, queda un cambio sin mensaje o un mensaje sin cambio. Se resuelve de raíz con el patrón **Transactional Outbox**: ni la API ni el worker publican en RabbitMQ. Cada cambio de estado se escribe **en la misma transacción** junto con una fila en la tabla `cambios`, que guarda el tipo de cambio y una instantánea completa de la entidad con su número de versión.

Un proceso independiente, el **relay**, es el único que lee esa tabla y publica:

1. **Secuenciador del feed** — asigna a cada cambio un número de secuencia creciente en transacciones serializadas; como es la única instancia que lo hace, la secuencia es densa y respeta el orden de confirmación (un lector que ya vio *n* nunca verá aparecer después una menor).
2. **Publicador** — publica con *publisher confirms* los comandos hacia el worker y las notificaciones hacia la cola de webhooks. Si cae entre publicar y marcar, republica: la entrega es **al-menos-una-vez** y todos los consumidores son idempotentes, lo que da un **efecto exactamente-una-vez** sobre el estado.

Un **barredor** periódico republica el comando de las reservas que siguen `pendientes`, sólo cuando las colas de comandos están vacías. Así, la tabla `cambios` cumple tres funciones con una sola escritura: **outbox**, **feed de reconciliación** (`GET /v1/cambios`) y **registro de auditoría**.

### Notificaciones: webhooks firmados

El **notificador** hace un `POST` a la URL registrada por el tenant por cada cambio, firmado con HMAC-SHA256 sobre la marca de tiempo y el cuerpo (`X-Firma: t=<unix>,v1=<hex>`); el receptor descarta mensajes de más de cinco minutos, lo que impide la falsificación y la reinyección (*replay*). Si no responde `2xx`, el mensaje pasa por colas de espera con TTL escalonado (10 s · 1 min · 5 min) y, agotados los intentos, a `webhooks.dlq`. Esa DLQ **no implica pérdida de información**: el webhook es un mecanismo de baja latencia, no de garantía — la garantía la da el feed.

Un **circuit breaker por tenant** (Entrega 6) deja de intentar contra un receptor caído: sus eventos esperan sin gastar reintentos y los demás tenants no lo notan.

### Continuidad operativa del tenant

El servicio **no aloja, replica ni respalda bases de datos de terceros**. Es la **fuente de verdad** del estado de las actividades y reservas de cada consumidor, y lo expone completo, paginado y ordenado. Con eso:

- **Operación normal** — el tenant mantiene su base al día con los webhooks (o sondeando el feed) y guarda la última secuencia aplicada como punto de control.
- **Modo contingencia** — si su base cae, su aplicación no se detiene: lee el estado vigente desde la API (`GET /v1/actividades/{id}/reservas`, paginado por cursor) y sigue admitiendo reservas, porque la API nunca dependió de su base.
- **Reconciliación** — al recuperarse lee `GET /v1/cambios?desde=<punto de control>` y aplica cada cambio sólo si su versión es mayor. Como cada cambio trae la instantánea completa, aplicarlo dos veces o fuera de orden no altera el resultado.

La plataforma de e-learning del diseño original pasa a ser el **cliente de referencia** (`aula`) que demuestra este comportamiento.

### Alta disponibilidad de la persistencia

La capa de persistencia es un esquema **primario-réplica**. Un servicio que se ofrece como fuente de verdad de terceros no puede tener el dato en un punto único de falla.

La replicación es **semi-sincrónica en modo `AFTER_SYNC`**: el primario no devuelve el `COMMIT` hasta que la réplica acusa haber persistido la transacción en su *relay log*. Como el worker confirma el mensaje a RabbitMQ recién después del `COMMIT`, toda reserva confirmada existe ya en dos nodos — **RPO = 0 para el dato confirmado**. El límite es explícito: si la réplica no responde dentro de `rpl_semi_sync_source_timeout`, MySQL degrada a replicación asíncrona; ese estado se monitorea (`Rpl_semi_sync_source_status`) y se registra como incidente.

El **failover es manual**, con un comando (`node scripts/sistema.js failover`), y la arquitectura tolera su duración: relay y worker distinguen errores de infraestructura de errores de datos y, ante los primeros, pausan sin consumir reintentos ni derivar mensajes a la DLQ; RabbitMQ y el outbox retienen el trabajo pendiente; la API responde `503` con `Retry-After` a las solicitudes nuevas. La cola amortigua el *trabajo en curso*, no la *admisión de trabajo nuevo*: la distinción es deliberada. Al promover la réplica, que recibe el alias de red `mysql-primary`, el consumo se reanuda de forma segura, porque la idempotencia del worker impide que una transacción ya confirmada vuelva a descontar cupo. Es manual a propósito: con dos nodos, decidir solo que el primario murió puede terminar en dos primarios; automatizarlo exige un tercer nodo que decida.

### Seguridad

Claves de 256 bits guardadas como hash SHA-256; `tenant_id` derivado siempre de la clave y nunca de la ruta o el cuerpo (un recurso ajeno responde `404`, no `403`); permisos por clave declarados en el contrato; límite de tasa por tenant (`429`), global entre instancias gracias a Redis; mínimo privilegio en MySQL con un usuario por componente; firma HMAC de webhooks con ventana contra la reinyección; y validación de las URLs de webhook contra **SSRF** —el notificador rechaza direcciones privadas, de *loopback* y nombres de servicios internos, y en el entorno local sólo admite una lista explícita de hosts.

Todos los saltos van cifrados con certificados de una CA local: HTTPS del navegador a los clientes, de los clientes a Traefik, de Traefik a cada instancia de la API y del notificador a los webhooks; AMQPS; MySQL con `require_secure_transport` y replicación con `SOURCE_SSL`; PostgreSQL y Redis solo por TLS. El recorrido de una inscripción en Aula:

```
navegador ──HTTPS──▶ Aula ──HTTPS──▶ Traefik ──HTTPS──▶ API (N) ──TLS──▶ MySQL primario ──TLS──▶ réplica
 (login, rol,         │ TLS            ▲  lee Docker por             │ outbox         (semisíncrona)
  CSRF)               ▼                │  socket-proxy (solo GET)    ▼
                   aula-db                                  relay ──AMQPS──▶ RabbitMQ ──AMQPS──▶ worker
                      ▲                                                          │
                      └──────────── webhook HTTPS + HMAC ◀── notificador ◀──AMQPS┘
```

Traefik lee Docker a través de un proxy que solo permite lecturas. Las personas se autentican en cada cliente (Aula, Canchas y Eventos) con contraseña, sesión del lado del servidor, CSRF y dos roles; el servicio no conoce a los usuarios finales. El análisis completo está en el [informe de amenazas](entrega-5/amenazas.md).

## Componentes

![Diagrama de despliegue](entrega-1/arquitectura.png)

Un host con **dieciséis contenedores** de Docker Compose (diecinueve con cuatro particiones de comandos), más k6 a pedido. Doce forman el servicio y su observabilidad; cuatro simulan organizaciones consumidoras independientes. El diagrama es el de la Entrega 1; los componentes marcados con su entrega se agregaron después.

| Contenedor | Rol | Redes | Expone |
|---|---|---|---|
| `traefik` | Gateway y descubrimiento de servicios: encuentra las instancias de la API por sus etiquetas, les hace health check y balancea (Entrega 4) | pública, docker | Sí (HTTPS: 3000; panel: 8080) |
| `socket-proxy` | Solo lecturas de la API de Docker para Traefik; cualquier escritura responde `403` (Entrega 5) | docker | No |
| `api` (Node.js) | API pública v1 y administración de tenants: autenticación, admisión, consultas, cancelación y feed; valida contra el contrato. Sin estado: escala con `--scale api=N` | pública, interna | No (por Traefik) |
| `relay` (Node.js) | Outbox: topología de RabbitMQ, secuenciador del feed, publicador y barredor | interna | No |
| `worker` (Node.js) | Comandos `reservar` y `cancelar`: asignación atómica de cupos; uno por partición (Entrega 6) | interna | No |
| `notificador` (Node.js) | Webhooks firmados con reintentos escalonados, circuit breaker por tenant y protección SSRF | interna, pública | No |
| `rabbitmq` | Comandos particionados, notificaciones, colas de espera y DLQ; solo AMQPS | interna | No |
| `redis` | Límite de tasa global y caché de autenticación de la API; solo TLS (Entrega 6) | interna | No |
| `prometheus` | Métricas de todos los componentes, por HTTPS (Entrega 6) | interna | Solo 127.0.0.1 |
| `grafana` | Dashboard provisionado sobre Prometheus (Entrega 6) | interna | Solo 127.0.0.1 |
| `mysql-primary` (MySQL 8 · InnoDB) | Persistencia: escrituras y lecturas; binlog + GTID | interna | No |
| `mysql-replica` (MySQL 8) | Réplica semi-sincrónica en `super_read_only`; se promueve en el failover | interna | No |
| `aula` (Node.js) | Cliente de referencia: e-learning con login, roles, contingencia y reconciliación | pública, tenant | Sí (web: 3001) |
| `aula-db` (PostgreSQL) | Base propia de Aula | tenant | No |
| `canchas`, `eventos` (Node.js) | Dos clientes livianos, un mismo código (`clientes/vitrina`) con dos perfiles: turnos de fútbol 5 y entradas a eventos. Cada uno con su tenant, sus cuentas y sus roles; sin base propia (integración final) | pública | Solo 127.0.0.1 (3003 y 3004) |

La red `publica` simula internet; la red `interna` contiene el broker y las bases del servicio; la red `tenant` es privada de Aula; la red `docker` (sin salida) une a Traefik con el proxy del socket. **Ningún consumidor tiene ruta de red hacia la base del servicio, ni el servicio hacia la del consumidor**: la única interfaz es HTTP, en ambos sentidos. Que Aula use PostgreSQL demuestra que el servicio no impone motor ni esquema. La API escala horizontalmente sin estado propio; los workers, de a uno por partición. El primario es único por definición, y el relay y el notificador, instancias únicas por diseño.

## Stack

| Componente | Tecnología | Motivo |
|---|---|---|
| API, relay, worker y notificador | Node.js (Express · mysql2 · amqplib) | Un lenguaje para los cuatro servicios; E/S no bloqueante |
| Contratos | OpenAPI 3.1 (REST y webhooks) · AsyncAPI 3.0 (mensajería) | Contratos verificables y documentación generada |
| Verificación de contratos | express-openapi-validator · Ajv · Schemathesis · Prism · oasdiff | La API y los mensajes se validan en ejecución; el CI verifica proveedor, consumidor y compatibilidad |
| Gateway y descubrimiento | Traefik (proveedor Docker) | Descubre las instancias sin configuración; el mismo gateway sirve para TLS y balanceo |
| Broker | RabbitMQ + plugin de exchange de hash consistente | Colas durables, `ack` manual, `prefetch`, TTL y *dead-lettering* nativos; particionado por clave |
| Base del servicio | MySQL 8 (InnoDB), primario + réplica semi-sincrónica | Transacciones ACID, bloqueo de fila, `CHECK`, columnas generadas, privilegios por columna, replicación sin pérdida de lo confirmado |
| Clientes de referencia | Node.js; Aula con PostgreSQL | Demuestran independencia de motor y de esquema, y el uso multi-tenant |
| Estado compartido de la API | Redis (TLS, scripts Lua) | Límite de tasa atómico y caché de permisos comunes a todas las instancias |
| Circuit breaker | opossum | Circuito por tenant con estados y eventos medibles |
| Observabilidad | prom-client · Prometheus · Grafana | Métricas de negocio y de infraestructura con un dashboard versionado en el repositorio |
| Pruebas de carga | k6 | Escenarios concurrentes reproducibles y métricas de latencia |
| Orquestación | Docker Compose | Todo el entorno con un comando (`node scripts/sistema.js demo`) |
| Integración continua | GitHub Actions | Contratos, pruebas, consumidor contra el mock, integración, seguridad, fallos y escalabilidad en cada PR |

## Estructura del repositorio

```
final-pdc/
├── .github/                       # CI, publicación de los contratos, plantillas y CODEOWNERS
├── reserva-cupos/                 # Aplicación
│   ├── docker-compose.yml         # Entorno completo con TLS (+ k6 a pedido)
│   ├── docker-compose.particiones.yml  # Cuatro particiones de comandos
│   ├── contrato/                  # openapi.yaml, asyncapi.yaml, CHANGELOG y excepciones de oasdiff
│   ├── compartido/                # Validación contra los contratos, firma de webhooks y personas, comunes a los componentes
│   ├── Infraestructura/
│   │   ├── mysql/primary/         # Primario: binlog, GTID, esquema, usuarios y semisync
│   │   ├── mysql/replica/         # Réplica semisíncrona en solo lectura
│   │   ├── postgres/              # Base propia de Aula
│   │   ├── rabbitmq/              # Broker con exchange de hash consistente
│   │   ├── redis/                 # Límite y caché de la API, solo TLS
│   │   ├── prometheus/ grafana/   # Recolección y dashboard provisionado
│   │   └── tls/                   # Configuración TLS de Traefik y RabbitMQ
│   ├── servicios/
│   │   ├── api/                   # API pública v1, validada contra openapi.yaml
│   │   ├── worker/                # Comandos reservar y cancelar
│   │   ├── relay/                 # Topología, secuenciador del feed, publicador y barredor
│   │   └── notificador/           # Webhooks firmados con reintentos, circuit breaker y protección SSRF
│   ├── clientes/
│   │   ├── aula/                  # Cliente de referencia con base propia, contingencia y reconciliación
│   │   └── vitrina/               # Canchas y Eventos: un cliente liviano con dos perfiles y un tenant cada uno
│   ├── scripts/                   # sistema.js: preparar, levantar, demo, failover, restaurar y pruebas
│   ├── seguridad/local/           # CA, certificados y credenciales generados (fuera de Git)
│   └── pruebas/
│       ├── carga/                 # k6: ráfaga, duplicados, límite, multitenant y tres clientes a la vez
│       ├── contrato/              # Schemathesis y oasdiff
│       ├── seguridad/ fallos/     # Suites de seguridad y matriz de fallos
│       └── final/                 # Recorrido, carga, curva, particiones, circuito, fallos bajo carga y escenario +1
└── docs/                          # Esta documentación, la de cada entrega y la de la integración final
```

## Escenario de validación

«Apertura de una materia de 10 cupos con la base del cliente caída»: el tenant *Aula* crea una actividad de 10 cupos y 500 alumnos solicitan una reserva. Cada admisión inserta su reserva `pendiente` y su cambio en una transacción y responde `202`; el relay secuencia y publica los 500 comandos; el worker confirma 10 y rechaza 490; el notificador envía los webhooks. A mitad de la ráfaga se detiene `aula-db`: Aula pasa a modo contingencia, lee los inscriptos desde la API y sigue admitiendo; al volver, reconcilia desde `/v1/cambios`.

Criterio de aceptación: **exactamente 10 confirmadas, 0 duplicadas, 0 cupos negativos**, y al finalizar la base de Aula coincide con el estado del servicio. Es también la demostración de la defensa final ([guion](final/demo.md) y [ensayo paso a paso](final/ensayo-paso-a-paso.md)).

## Alcance y límites

**Extensiones, en orden de recorte si el calendario lo exigía:** particionado por actividad (implementado en la Entrega 6) · límite de tasa por tenant (implementado en la Entrega 5, global desde la Entrega 6) · reintentos escalonados de webhooks (implementados en la Entrega 4) · webhooks (el tenant sondearía el feed). El núcleo que prueba las garantías no se recorta.

**Límites:**

- Un único host.
- El relay es de instancia única: su caída demora, no pierde.
- El failover de MySQL es un script que se ejecuta a pedido (no hay detección automática); volver a la topología con réplica requiere recrear el entorno.
- Si vence el tiempo límite de la réplica, MySQL degrada a replicación asíncrona.
- La admisión durable está acotada por el `COMMIT` semisíncrono del primario: agregar API o particiones no lo elimina (ver las [mediciones de la Entrega 6](entrega-6/README.md)).
- Redis es una sola instancia: si cae, `/v1` responde `503` hasta que vuelve. Se eligió así, y no un límite por instancia, porque con N API ese límite se multiplicaría por N.
- El estado de los circuitos del notificador es de su proceso: con varios notificadores, cada uno tendría su propio circuito por tenant.
- Cambiar la cantidad de particiones con tráfico en curso puede desordenar los comandos de una actividad mientras dura el cambio. Hacerlo con la carga detenida.
- Las sesiones de Aula, Canchas y Eventos viven en la memoria de su proceso: cada cliente es una sola instancia y, al reiniciarse, las personas vuelven a iniciar sesión. Canchas y Eventos reconstruyen su vista desde el feed.
- Los webhooks son al-menos-una-vez: el receptor deduplica.
- `metadata` es opaca, de hasta 16 KB, sin búsquedas por su contenido.
- Se autentica cada servidor con su certificado; los clientes se autentican con credenciales, no con certificados (sin mTLS). La CA es local y sin rotación automática.
- Las contraseñas de la infraestructura siguen en el repositorio (ver [credenciales locales](operacion.md#credenciales-locales)).

**Fuera de alcance:** alojar, replicar o respaldar bases de datos de los tenants · alta de tenants autoservicio (la hace el operador con la API de administración) · que el servicio conozca a los usuarios finales del tenant (los autentica cada cliente) · listas de espera · modificación de la capacidad de una actividad · pagos · certificados de una autoridad pública y TLS mutuo · cifrado en reposo.

Cómo cambió el alcance durante la cursada (revisiones del plan): ver el [índice de la documentación](README.md#plan-y-revisiones).
