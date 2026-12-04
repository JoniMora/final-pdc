# reserva-cupos

La aplicación del proyecto: el servicio de reserva de cupos, sus clientes de referencia (Aula, Canchas y Eventos), la infraestructura en Docker Compose, los contratos y las pruebas. La presentación del proyecto está en el [README del repositorio](../README.md).

```shell
node scripts/sistema.js demo        # levanta todo y comprueba que responda
node scripts/sistema.js estado      # contenedores y replicación
node scripts/sistema.js detener
```

| Carpeta | Contenido |
|---|---|
| [`servicios/`](servicios/) | API, worker, relay y notificador |
| [`clientes/`](clientes/) | Aula y la vitrina (Canchas y Eventos) |
| [`contrato/`](contrato/) | OpenAPI, AsyncAPI y su historial de versiones |
| [`compartido/`](compartido/) | Código común: validación contra los contratos, firma de webhooks y personas |
| [`Infraestructura/`](Infraestructura/) | Configuración de MySQL, PostgreSQL, RabbitMQ, Redis, Prometheus, Grafana y TLS |
| [`scripts/`](scripts/) | `sistema.js` y los scripts de verificación |
| [`pruebas/`](pruebas/) | Carga con k6, contrato, seguridad, matriz de fallos y pruebas de la integración final |

Requisitos, accesos, tenants, failover y problemas frecuentes: [operación](../docs/operacion.md). Pruebas e integración continua: [pruebas](../docs/pruebas.md).
