"use strict";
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
                ? "No pudimos conectar con Aula. Revisá tu conexión."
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
