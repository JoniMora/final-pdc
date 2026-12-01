# Documentación

Índice de la documentación del proyecto. Para una presentación breve y cómo levantarlo, ver el [README del repositorio](../README.md).

## El sistema

| Documento | Contenido |
|---|---|
| [Arquitectura](arquitectura.md) | El problema, la solución y sus patrones, los componentes y las redes, el stack, la estructura del repositorio, el escenario de validación y los límites |
| [Operación](operacion.md) | Levantar el entorno, accesos, tenants y permisos, la API v1, los clientes de referencia, escalar, failover, logs, problemas frecuentes y credenciales |
| [Pruebas](pruebas.md) | Pruebas de cada componente, seguridad, matriz de fallos, carga, escenario +1, escalabilidad e integración continua |
| [Contratos](../reserva-cupos/contrato/) | OpenAPI 3.1 (API v1 y webhooks) y AsyncAPI 3.0 (mensajería), con su [historial de versiones](../reserva-cupos/contrato/CHANGELOG.md); publicados en [GitHub Pages](https://jonimora.github.io/final-pdc/) |

## Integración final y defensa

| Documento | Contenido |
|---|---|
| [Demo final](final/demo.md) | Orden, explicación, checklist y plan B de la demo |
| [Ensayo paso a paso](final/ensayo-paso-a-paso.md) | La demo a mano: se cae la base del cliente, se cae nuestro servidor y tres clientes a la vez |
| [Guía de defensa](final/defensa.md) | Mapa del código, preguntas probables y ensayo cruzado |
| [Aula por rol](final/aula-por-rol.md) · [Canchas y Eventos por rol](final/canchas-eventos-interfaz.md) | Pantallas y permisos de cada rol en los clientes |
| [Ensayos](final/ensayos/) | Registros de los ensayos de la demo y del arranque |

## Por entrega

Cada entrega tiene su tag en el repositorio (ver la [tabla de entregas](../README.md#entregas)) y su documento con las decisiones tomadas en ella.

| Entrega | Documentos |
|---|---|
| 0 — Plan del proyecto | [Plan](entrega-0/Entrega0-Plan-del-proyecto.pdf) (descripción, Gantt por módulo, épicas, sprints y reparto) · [infografía](entrega-0/infografia.png) |
| 1 — Propuesta de arquitectura | [Informe](entrega-1/informe.md) (modelo 4+1, contrato de la API v1, matriz de fallos y límites) · [diagrama](entrega-1/arquitectura.png) y su [fuente Mermaid](entrega-1/arquitectura.mmd) · [presentación](entrega-1/presentacion.pdf) |
| 2 — Infraestructura | [Evidencias](entrega-2/evidencias/README.md): salida de los comandos de verificación y capturas de Aula |
| 3 — Comunicación | [Certificación](entrega-3/README.md): canales, semántica de cada uno y caso de concurrencia · [evidencias](entrega-3/evidencias/README.md) |
| 4 — Middleware | [Certificación](entrega-4/README.md): contratos, descubrimiento de servicios y verificación del desacople · [evidencias](entrega-4/evidencias/README.md) |
| 5 — Seguridad y confiabilidad | [Certificación](entrega-5/README.md) · [informe de amenazas](entrega-5/amenazas.md) · [evidencias](entrega-5/evidencias/README.md) de seguridad, cifrado y fallos |
| 6 — Patrones y escalabilidad | [Certificación](entrega-6/README.md): mediciones de carga y escalado · [patrones](entrega-6/patrones.md) · [evidencias](entrega-6/evidencias/README.md) |

## Plan y revisiones

| Entrega | Módulo | Período estimado | Entregable certificable |
|---|---|---|---|
| 0 — Plan de proyecto | Definición del proyecto | 31/08 – 06/09 · rev. 17/09 y 22/09 | Plan, Gantt, épicas y reparto |
| 1 — Propuesta de arquitectura | 1 — Introducción a la programación distribuida | 31/08 – 06/09 · rev. 17/09 y 22/09 | Vistas 4+1, contrato v1, matriz de fallos, diagrama, informe |
| 2 — Infraestructura | 2 — Infraestructura | 28/09 – 11/10 | Nueve contenedores y tres redes; primario-réplica semi-sincrónico; esquema y usuarios por componente; topología RabbitMQ |
| 3 — Comunicación | 3 — Comunicación | 05/10 – 25/10 | Contrato OpenAPI v1; autenticación y aislamiento; admisión `202` con `Idempotency-Key`; listado; outbox, relay y feed |
| 4 — Middleware | 4 — Middleware | 12/10 – 01/11 | Worker idempotente (`reservar` / `cancelar`); notificador de webhooks con HMAC, reintentos escalonados y DLQ |
| 5 — Seguridad y tolerancia a fallos | 5 — Seguridad y fallos | 19/10 – 08/11 | Cliente de referencia con contingencia y reconciliación; matriz de fallos ejecutada; pruebas de aislamiento, firma y SSRF |
| 6 — Escalabilidad | 6 — Escalabilidad | 02/11 – 15/11 | k6: actividad caliente 10 / 0 / 0; escenario multi-tenant; particionado con 1 y N workers; latencia de webhooks |
| 7 — Integración final | Cierre y defensa | 16/11 – 29/11 | Demostración en vivo del escenario +1, documentación consolidada, release final y defensa |

Revisiones del plan:

- **Revisión 1 (17/09/2026)** — persistencia primario-réplica con replicación semi-sincrónica: el nodo único de MySQL era un punto único de falla.
- **Revisión 2 (22/09/2026)** — ampliación de alcance a pedido de la cátedra: API pública multi-tenant para cualquier dominio con cupo y continuidad operativa de los sistemas consumidores ante la caída de su propia base de datos.
- **Revisión 3 (14/11/2026)** — la plantilla de la Entrega 5 exige autenticación de usuarios, autorización y cifrado entre componentes: la autenticación de las personas (en el cliente de referencia, Aula) y TLS en el entorno local dejan de estar fuera de alcance, y la administración de tenants pasa de un script a una API del operador. El servicio sigue sin conocer a los usuarios finales: autentica tenants (con permisos por clave) y al operador.

## Gestión del trabajo

- [Wiki](https://github.com/JoniMora/final-pdc/wiki): flujo de trabajo, decisiones, glosario, ensayos de la demo y guía de defensa.
- [Tablero](https://github.com/users/JoniMora/projects/1): issues por sprint, estado e integrante.
