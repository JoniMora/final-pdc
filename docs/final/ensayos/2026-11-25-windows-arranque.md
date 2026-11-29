# Ensayo en Windows: arranque desde volúmenes vacíos (issue #52)

- **Fecha:** 25/11/2026.
- **Quién:** María Constanza Gigli, en su equipo.
- **Equipo:** Windows, PowerShell en la terminal de IntelliJ, Docker Desktop con el almacenamiento en un disco externo.
- **Resultado:** aprobado. El entorno arrancó con cuatro particiones en una sola ejecución, sin reintentos, y el recorrido funcional pasó completo.

## Arranque

```powershell
node scripts/sistema.js restaurar --confirmar --particiones 4
```

`restaurar` borró los volúmenes (contenedores y datos) y volvió a levantar todo con `demo`. Las comprobaciones finales:

```
Réplica: canal configurado con TLS.
Réplica: conectada al primario por TLS y aplicando.
OK: Grafana termina de inicializar su base
Grafana: acceso del admin verificado por HTTPS; no hace falta cambiar la contraseña.
OK: la API responde por Traefik y ve MySQL
OK: Aula responde
OK: replicación semisincrónica activa
OK: 4 partición(es) de comandos enlazada(s)
OK: Prometheus recolecta todos sus destinos (9 destinos)
OK: tenant de la demo creado
OK: tenant de Canchas creado (límite 500/s)
OK: Canchas responde y lee su feed
OK: tenant de Eventos creado (límite 20/s)
OK: Eventos responde y lee su feed
Listo para la demo:
```

## Recorrido funcional

```powershell
node pruebas/final/recorrido.js
```

```
OK: No se accede a materias sin sesión
OK: Administrador y alumno se autentican por HTTPS
OK: El alumno no puede crear materias
OK: El administrador crea una materia de un cupo
OK: La primera reserva se confirma y consume el cupo
OK: La segunda reserva se rechaza sin sobreasignar
OK: El alumno cancela su reserva y se devuelve el cupo
OK: El lugar liberado puede asignarse a otro participante
Recorrido final aprobado.
```

## Qué hubo que ajustar antes (commit 42b4747)

Para que el arranque pasara en este equipo se corrigió:

- MySQL (primario y réplica) tiene 8 minutos de gracia para inicializarse, y la espera total de `demo` sube a 1800 segundos.
- El diagnóstico de RabbitMQ corre como el usuario `rabbitmq`, recién cuando existe su cookie.
- `demo` espera a que Grafana inicialice su base y verifica el acceso del admin por HTTPS antes de intentar fijar la contraseña.

## Alcance

Prueba el arranque desde volúmenes vacíos y el recorrido en Windows. Se conservó `seguridad/local/`: los certificados y las credenciales ya existían, así que no prueba la generación desde una carpeta de seguridad vacía. Tampoco incluye la demo con fallos (Partes 1 a 3 del ensayo paso a paso).
