"use strict";
fetch("/api/config", { cache: "no-store" }).then(r => { if (!r.ok) throw Error("config"); return r.json(); }).then(config => {
    const cancha = config.id === "canchas";
    document.body.classList.add(cancha ? "canchas" : "eventos");
    document.title = config.nombre + " · Iniciar sesión";
    document.getElementById("marca-nombre").textContent = config.nombre.toLowerCase();
    document.getElementById("bienvenida").textContent = "BIENVENIDO A " + config.nombre.toUpperCase();
    document.getElementById("presentacion").textContent = cancha ? "Un lugar para jugar en equipo." : "Un lugar para compartir momentos.";
    document.getElementById("descripcion").textContent = cancha ? "Consultá los partidos y organizá tus turnos, todo en un mismo lugar." : "Consultá los eventos y organizá tus entradas, todo en un mismo lugar.";
    document.getElementById("sello").textContent = cancha ? "Partidos · Cupos · Turnos" : "Eventos · Cupos · Entradas";
    document.getElementById("roles").textContent = cancha ? "Ingresá con tu cuenta de jugador o administrador." : "Ingresá con tu cuenta de asistente o administrador.";
    document.getElementById("pie").textContent = config.nombre + " · Gestión de reservas";
}).catch(() => { /* El formulario permite reintentar aunque no cargue la presentación. */ });

(() => {
    // El envío se intercepta apenas carga la página: si se esperara a /auth/me,
    // un Enter temprano mandaría el formulario de forma nativa.
    const formulario = document.querySelector("#login");
    const boton = formulario.querySelector("button");
    const etiquetaBoton = boton.innerHTML;
    formulario.addEventListener("submit", async (evento) => {
        evento.preventDefault();
        const error = document.querySelector("#error-login");
        boton.disabled = true;
        boton.textContent = "Ingresando…";
        error.hidden = true;
        try {
            const r = await fetch("/auth/login", {
                method: "POST",
                signal: AbortSignal.timeout(30000),
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    usuario: formulario.elements
                        .namedItem("usuario")
                        .value.trim(),
                    password: formulario.elements.namedItem("password").value,
                }),
            });
            if (!r.ok) {
                const mensajes = {
                    401: "El usuario o la contraseña no son correctos.",
                    429: "Hubo demasiados intentos. Esperá antes de volver a ingresar.",
                    503: "No podemos iniciar sesión ahora. Intentá nuevamente en unos momentos.",
                };
                throw Error(
                    mensajes[r.status] ||
                        "No pudimos iniciar sesión. Intentá nuevamente.",
                );
            }
            formulario.elements.namedItem("password").value = "";
            location.replace("/");
        } catch (e) {
            // Los navegadores no coinciden en el texto de un fallo de red, pero sí en el tipo.
            const sinConexion = e.name === "TypeError" || e.name === "TimeoutError";
            error.textContent = sinConexion
                ? "No pudimos conectar con este espacio. Revisá tu conexión."
                : e.message;
            error.hidden = false;
        } finally {
            boton.disabled = false;
            boton.innerHTML = etiquetaBoton;
        }
    });

    fetch("/auth/me", { cache: "no-store" })
        .then((r) => {
            if (r.ok) location.replace("/");
        })
        .catch(() => {
            /* Sin sesión o sin conexión: queda el formulario. */
        });
})();
