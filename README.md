# Servicio multi-tenant de reserva de cupos

[![CI](https://github.com/JoniMora/final-pdc/actions/workflows/ci.yml/badge.svg)](https://github.com/JoniMora/final-pdc/actions/workflows/ci.yml)

**Programación Distribuida y Componentes · Proyecto Final · Grupo 15**
Jonathan Mora Colodrero · María Constanza Gigli

Un servicio que asigna cupos limitados —una materia, un turno de fútbol 5, una entrada a un evento— cuando la demanda llega toda junta, sin asignar nunca más lugares de los que existen ni registrar dos veces a la misma persona. Cualquier organización lo usa por una API HTTP con su propia clave (multi-tenant), y si su base de datos se cae, sigue operando con el servicio y se reconcilia al volver.

Parte de la temática 7 de la consigna (plataforma de e-learning de alta concurrencia), generalizada a cualquier dominio con cupo.

## Arquitectura

![Diagrama de despliegue](docs/entrega-1/arquitectura.png)

- **Admisión y decisión separadas** (*Queue-Based Load Leveling*): la API registra cada solicitud como `pendiente` y responde `202`; un worker decide de a una con un `UPDATE` condicional, así que es la base de datos la que impide la sobreasignación. Los comandos se reparten en particiones por actividad.
- **Outbox transaccional:** cada cambio se guarda en la misma transacción que una fila de la tabla `cambios`; el relay la publica en RabbitMQ, y la misma tabla es el feed de reconciliación (`GET /v1/cambios`) y el registro de auditoría.
- **Webhooks firmados** con HMAC, reintentos escalonados, DLQ y un circuit breaker por tenant.
- **Continuidad del cliente:** si cae la base del tenant, lee el estado desde la API y sigue admitiendo; al volver, se reconcilia con el feed.
- **MySQL primario + réplica semisincrónica:** ninguna reserva confirmada se pierde (RPO 0); failover manual con un comando.
- **Seguridad:** TLS en todos los saltos con una CA local, permisos por clave, límite de tasa por tenant y protección contra SSRF.
- **Escala horizontal:** la API no guarda estado (límite y caché en Redis) y corre detrás de Traefik; métricas en Prometheus y Grafana.

Son dieciséis contenedores de Docker Compose en un host: el servicio, su observabilidad y tres clientes de referencia con su propio tenant, cuentas y roles: **Aula** (e-learning, con base PostgreSQL propia), **Canchas** (turnos de fútbol 5) y **Eventos** (entradas). Detalle completo: [arquitectura](docs/arquitectura.md).

## Cómo levantarlo

Requisitos: Git, Docker Desktop (Compose 2.17 o superior), Node.js 22 o superior y OpenSSL (en Windows sirve el que trae Git).

```shell
git clone https://github.com/JoniMora/final-pdc.git
cd final-pdc/reserva-cupos
node scripts/sistema.js demo
```

`demo` genera los certificados y las credenciales locales, construye y levanta todo, configura la réplica, crea los tenants y comprueba que cada componente responda. Termina con **"Listo para la demo"**; la primera vez tarda varios minutos. Funciona igual en macOS, Linux y Windows (PowerShell).

| Qué | Dónde |
|---|---|
| Aula | https://localhost:3001 |
| Canchas · Eventos | https://localhost:3003 · https://localhost:3004 |
| API v1 (por Traefik) | https://localhost:3000 |
| Grafana | https://localhost:3002 |

Los usuarios y contraseñas quedan en `reserva-cupos/seguridad/local/accesos-locales.txt`, que se genera en cada equipo y no está en Git. Para que el navegador no muestre advertencias, hay que confiar en la CA local (`seguridad/local/ca.crt`). Para detener todo: `node scripts/sistema.js detener`.

Otros comandos, el failover y los problemas frecuentes están en [operación](docs/operacion.md); las pruebas y el CI, en [pruebas](docs/pruebas.md).

## Entregas

| Entrega | Contenido | Tag |
|---|---|---|
| 0 | Plan del proyecto | `v0.2-plan-del-proyecto` |
| 1 | Propuesta de arquitectura (modelo 4+1) | `v1.2-propuesta-arquitectura` |
| 2 | Infraestructura: contenedores, redes, primario-réplica semisíncrono y RabbitMQ | `v2.1-infraestructura` |
| 3 | Comunicación: API v1 síncrona, outbox → relay → RabbitMQ → worker y caso de concurrencia | `v3-comunicacion` |
| 4 | Middleware: contratos OpenAPI y AsyncAPI verificados en CI, descubrimiento de servicios, cancelación y webhooks firmados | `v4-middleware` |
| 5 | Seguridad y confiabilidad: roles en Aula, permisos por clave, administración de tenants, límite de tasa, TLS en todos los saltos y matriz de fallos | `v5-seguridad` |
| 6 | Patrones y escalabilidad: Redis, particiones, circuit breaker, admisión por lotes, Prometheus y Grafana, carga con k6 | `v6-escalabilidad` |
| Final | Integración: todo con un comando, failover manual, tres clientes con cuentas y roles, demo y defensa | `v7-final` |

Las entregas 0, 1 y 2 tienen además el tag original, sin las correcciones (`v0-plan-del-proyecto`, `v1-propuesta-arquitectura`, `v2-infraestructura`).

## Documentación

- [Índice de la documentación](docs/README.md): arquitectura, operación, pruebas, cada entrega, plan y revisiones.
- [Contratos de la API y de la mensajería](https://jonimora.github.io/final-pdc/), publicados en GitHub Pages.
- [Demo final](docs/final/demo.md) y [guía de defensa](docs/final/defensa.md).
- [Wiki](https://github.com/JoniMora/final-pdc/wiki) y [tablero](https://github.com/users/JoniMora/projects/1).

## Equipo

| Integrante | Frente de trabajo |
|---|---|
| **Jonathan Mora Colodrero** (leg. 100462) | Infraestructura y procesamiento asíncrono: Docker Compose, MySQL primario-réplica y failover, topología RabbitMQ, relay, worker y notificador |
| **María Constanza Gigli** (leg. 112075) | API pública y cliente de referencia: contrato OpenAPI, API v1 completa, Aula con contingencia y reconciliación, pruebas de carga con k6 |

Los dos puntos de integración entre ambos frentes —el esquema de la tabla `cambios` y el contrato del webhook— se acuerdan al inicio y se revisan de forma cruzada.
