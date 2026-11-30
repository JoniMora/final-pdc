"use strict";

fetch("/api/config").then(r => r.json()).then(config => {
    document.body.classList.add(config.id);
    document.getElementById("marca").textContent = config.nombre;
    document.title = config.nombre + " · Ingresar";
}).catch(() => { document.getElementById("error").textContent = "No pudimos conectar. Recargá para volver a intentar."; });

document.getElementById("login").addEventListener("submit", async evento => {
    evento.preventDefault();
    const boton = evento.target.querySelector("button");
    boton.disabled = true;
    document.getElementById("error").textContent = "";
    try {
        const respuesta = await fetch("/auth/login", {
            method: "POST",
            signal: AbortSignal.timeout(30000),
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                usuario: document.getElementById("usuario").value.trim(),
                password: document.getElementById("password").value
            })
        });
        if (!respuesta.ok) throw Error(respuesta.status === 401
            ? "Usuario o contraseña incorrectos."
            : respuesta.status === 429 ? "Esperá antes de volver a intentar."
            : "No pudimos iniciar sesión. Volvé a intentar.");
        location.replace("/");
    } catch (error) {
        document.getElementById("error").textContent = error.name === "TypeError" || error.name === "TimeoutError"
            ? "No pudimos conectar. Volvé a intentar." : error.message;
    } finally {
        boton.disabled = false;
    }
});
