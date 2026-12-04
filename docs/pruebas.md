# Pruebas

Cómo se verifica el sistema: pruebas de cada componente, seguridad, fallos, carga y escalabilidad, y qué corre el CI en cada PR. Los comandos se corren desde `reserva-cupos`; salvo las pruebas de cada componente, requieren el entorno levantado (ver [operación](operacion.md)).

Varias suites dejan su salida como evidencia en `docs/entrega-5/evidencias/` o `docs/entrega-6/evidencias/`. Esas carpetas guardan las corridas oficiales de cada entrega: después de un ensayo, revisar `git status` y descartar lo que no se quiera reemplazar.

## Pruebas de cada componente

```shell
for c in compartido servicios/api servicios/worker servicios/relay servicios/notificador clientes/aula clientes/vitrina; do (cd $c && npm ci && npm test); done
```

Incluyen el control de acceso de la API (permisos, límite, `/admin`), la admisión por lotes, la caché de autenticación y el límite con Redis (con un doble del transporte), las particiones, el circuit breaker y los reintentos del notificador, el login, las sesiones, el CSRF y los roles de Aula (también contra el backend real de Aula con la API simulada), la reconciliación, la configuración TLS común y el cliente liviano de Canchas y Eventos (proyección por versión, firma, aislamiento, personas y origen de las escrituras). Los reportes de carga se prueban con `node --test pruebas/final/test/*.test.js`.

## Recorrido funcional

```shell
node pruebas/final/recorrido.js
```

De punta a punta por Aula: sin sesión no hay acceso, el alumno no crea materias, el administrador crea una de un cupo, la primera reserva se confirma, la segunda se rechaza, la cancelación devuelve el cupo y el lugar liberado se puede volver a asignar.

## Seguridad

```shell
node scripts/sistema.js seguridad
```

Corre tres suites y deja su salida en `docs/entrega-5/evidencias/`:

- `pruebas/seguridad/api.js`: aislamiento entre tenants, permisos, administración y rotación, límite de tasa, firma y reinyección de webhooks, SSRF.
- `pruebas/seguridad/aula.js`: login, roles, CSRF, propiedad de las reservas, reconstrucción desde el feed y operación con `aula-db` detenida.
- `pruebas/seguridad/cifrado.js`: TLS positivo y negativo en cada protocolo y puerto, `Ssl_cipher` por servicio, `ssl` en cada conexión de RabbitMQ y PostgreSQL, réplica cifrada, proxy del socket y una captura de tráfico Traefik → API.

El análisis de amenazas que estas suites verifican está en el [informe de amenazas](entrega-5/amenazas.md).

## Matriz de fallos

```shell
node scripts/sistema.js fallos                 # todos (unos 10 minutos)
node scripts/sistema.js fallos worker          # uno o varios: worker relay rabbitmq notificador api redis mysql-replica aula-db tenant mysql-primary
node pruebas/fallos/matriz.js --e6 redis tenant  # evidencias en docs/entrega-6/evidencias/matriz/
```

El arnés ([`pruebas/fallos/arnes.js`](../reserva-cupos/pruebas/fallos/arnes.js)) lanza una ráfaga de reservas que reintenta como un cliente correcto, detiene el componente a mitad de la ráfaga, lo vuelve a iniciar y verifica por la API: exactamente tantas confirmadas como cupos, ninguna pendiente, ningún participante con dos reservas activas y `cupos_disponibles` coherente. Cada escenario deja `docs/entrega-5/evidencias/fallos/<escenario>.txt`, y la corrida completa, [`resumen.md`](entrega-5/evidencias/fallos/resumen.md).

`mysql-primary` va último: termina el primario con SIGKILL, lo deja aislado, promueve la réplica, le pasa el alias de red `mysql-primary` (los clientes no cambian su configuración y el certificado de la réplica también vale para ese nombre) y mide el RTO y el RPO. Deja la réplica como primario y sin réplica; para volver a la topología inicial: `node scripts/sistema.js restaurar` (ver [si se cae el primario](operacion.md#si-se-cae-el-primario)).

## Contrato, carga y límite de tasa

```shell
CLAVE=$(node scripts/sistema.js tenant "Schemathesis" --limite 1000/1000)
docker run --rm --network reserva-cupos-infra_publica -e SCHEMATHESIS_HOOKS=/config/hooks.py \
  -v "$PWD/contrato:/contrato:ro" -v "$PWD/pruebas/contrato:/config:ro" -v "$PWD/seguridad/local/ca.crt:/tls/ca.crt:ro" \
  schemathesis/schemathesis:4.33.1 --config-file /config/schemathesis.toml \
  run /contrato/openapi.yaml --url https://traefik --tls-verify /tls/ca.crt -H "Authorization: Bearer $CLAVE" \
  --exclude-tag administracion --checks all --max-examples 25 --seed 2026 --generation-with-security-parameters false

docker compose run --rm k6 run -e API_KEY=$CLAVE /pruebas/carga/rafaga.js
docker compose run --rm k6 run -e CLAVE_SATURADO=$(node scripts/sistema.js tenant A --limite 10/20) \
  -e CLAVE_VECINO=$(node scripts/sistema.js tenant B --limite 10/20) /pruebas/carga/limite.js
```

k6 verifica el certificado del gateway con la CA local (`SSL_CERT_FILE`). La ráfaga (500 solicitudes sobre 10 cupos) termina con 10 confirmadas, 490 rechazadas y ninguna pendiente. `limite.js` satura un tenant y comprueba que recibe `429` y que el vecino no.

Los cambios incompatibles de los contratos se rechazan con `pruebas/contrato/oasdiff.sh <tag>` y `pruebas/contrato/compatibilidad-mensajes.sh`; Aula se prueba contra un mock de Prism generado del contrato con `PRISM_URL`.

## Tres clientes a la vez

Ráfaga simultánea sobre Canchas, Eventos y Aula (200 solicitudes a una actividad de 10 cupos de cada uno): 10 confirmadas en cada uno, `429` solo para Eventos (límite de 20 por segundo) y `404` al pedir la actividad de un tenant con la clave de otro.

```shell
docker compose run --rm k6 run \
  -e CANCHAS="$(cat seguridad/local/canchas/clave-api)" \
  -e EVENTOS="$(cat seguridad/local/eventos/clave-api)" \
  -e AULA="$(grep -o 'rc_aula_[0-9a-f]*' docker-compose.yml | head -1)" \
  /pruebas/carga/tres-clientes.js
```

## Escenario +1

```shell
node pruebas/final/escenario-mas-uno.js            # de corrido
node pruebas/final/escenario-mas-uno.js --pausas   # con pausas, para mostrarlo en vivo
```

El [escenario de validación](arquitectura.md#escenario-de-validación) del plan: una materia de 10 cupos, 500 alumnos a la vez por Aula y `aula-db` detenida a mitad de la ráfaga. Verifica 10 confirmadas, 490 rechazadas, 0 duplicadas y que, al volver, la base de Aula coincide con el servicio. Cada corrida deja su registro en [`docs/final/ensayos/`](final/ensayos/).

## Patrones y escalabilidad

Con el entorno de cuatro particiones (`node scripts/verificar-e6.js levantar`), un comando por requisito; cada uno deja su evidencia en `docs/entrega-6/evidencias/`:

```shell
node scripts/verificar-e6.js circuito           # circuit breaker con un receptor que falla y se recupera
node pruebas/final/circuito-aula.js             # el mismo ciclo con Aula real
node scripts/verificar-e6.js redis              # límite global, caché e invalidación con 1, 2 y 4 API
node pruebas/final/particiones.js 4             # orden por actividad con 4 particiones (y 1, en el entorno base)
node pruebas/final/reducir-particiones.js       # de 4 a 1 partición sin comandos varados
node scripts/verificar-e6.js carga              # k6: caliente, multitenant y rampa, con informes HTML
node pruebas/final/curva-admisiones.js          # admisiones con 1, 2 y 4 API, 3 repeticiones
node scripts/verificar-e6.js fallos             # una API y un worker detenidos durante la ráfaga
```

No ejecutar dos a la vez: todos miden sobre el mismo primario. Los resultados y su análisis están en la [Entrega 6](entrega-6/README.md).

## Integración continua

[`.github/workflows/ci.yml`](../.github/workflows/ci.yml) corre en cada PR:

| Trabajo | Qué verifica |
|---|---|
| Contratos | OpenAPI y AsyncAPI válidos; sin cambios incompatibles respecto de `main`. |
| Pruebas | `npm test` en cada componente. |
| Aula contra el mock del contrato | El consumidor funciona solo con el contrato (Prism). |
| Integración | Con TLS: Schemathesis contra la API pública y contra la administración, la ráfaga de 500 sobre 10 cupos y el límite de tasa con k6. |
| Seguridad, cifrado y matriz de fallos | `demo` desde volúmenes vacíos, el recorrido funcional, las tres suites de seguridad, la ráfaga a los tres clientes y la matriz de fallos completa, Redis y failover incluidos (el escenario del tenant sin esperar la DLQ). Sube las evidencias como artifact. |
| Escalabilidad | Con cuatro particiones: circuit breaker, Redis con 1, 2 y 4 API, orden por partición, los tres escenarios de carga y los fallos bajo carga. Sube las evidencias como artifact. |
| CI completo | Que todos los anteriores hayan terminado bien. Es el check obligatorio de `main`. |

Cada job genera en el runner su propia CA y credenciales: no hay secretos en el repositorio ni en GitHub.
