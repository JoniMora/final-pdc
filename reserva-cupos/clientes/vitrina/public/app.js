"use strict";

// Interfaz del cliente de referencia. Todo lo que viene del servicio se
// inserta como texto (textContent), nunca como HTML.

const $ = (id) => document.getElementById(id);

function h(etiqueta, atributos = {}, ...hijos) {
    const el = document.createElement(etiqueta);
    for (const [clave, valor] of Object.entries(atributos)) {
        if (valor === null || valor === undefined || valor === false) continue;
        if (clave === "clase") el.className = valor;
        else if (clave.startsWith("on"))
            el.addEventListener(clave.slice(2), valor);
        else el.setAttribute(clave, valor === true ? "" : valor);
    }
    for (const hijo of hijos.flat()) {
        if (hijo === null || hijo === undefined || hijo === false) continue;
        el.append(hijo instanceof Node ? hijo : String(hijo));
    }
    return el;
}

const ETIQUETAS = {
    confirmada: "Confirmadas",
    pendiente: "Pendientes",
    rechazada: "Rechazadas",
    cancelada: "Canceladas",
    fallida: "Fallidas",
};

let config = null;
let sesion = null;
const esAdmin = () => sesion?.usuario.rol === "administrador";
let estado = null;
let firmaLista = "";
let firmaWebhooks = "";
let firmaDetalle = "";
let detalleId = null;
let pestana = "confirmada";
let visiblesReservas = 50;
let actualizacion = null;
let reservando = false;
let creando = false;
let cambiandoEstado = false;
let ultimaActividadDetalle = null;
const intentos = new Map();
const cancelando = new Set();
const ESTADOS_PERSONA = {
    confirmada: "Confirmada",
    pendiente: "Pendiente",
    rechazada: "Rechazada",
    cancelada: "Cancelada",
    fallida: "No procesada",
};
const DOMINIOS = {
    canchas: {
        ceja: "QUE NO FALTE NADIE",
        presentacion: "El próximo partido empieza acá.",
        descripcion:
            "Organizá los turnos, sumá jugadores y seguí cada lugar de tu cancha.",
        catalogo: "Turnos de fútbol 5",
        nueva: "Crear turno",
        detalle: "TURNO DE FÚTBOL 5",
        total: "Turnos creados",
        libres: "Lugares para jugar",
        confirmadas: "Jugadores confirmados",
        reservar: "Sumar jugador",
        reservas: "Jugadores del turno",
        nombre: "Nombre del turno",
        ejemplo: "Ej. Partido del viernes",
        ilustracion: "El equipo se arma de a uno",
        sinCupo: "El turno está completo.",
        creada: "El turno ya está creado.",
        nota: "Elegí la cancha, el día y la hora. Después sumá a los jugadores.",
    },
    eventos: {
        ceja: "HACÉ QUE SUCEDA",
        presentacion: "Grandes momentos. Un lugar para cada uno.",
        descripcion:
            "Prepará tus eventos, gestioná las entradas y acompañá a cada asistente.",
        catalogo: "Próximos eventos",
        nueva: "Crear evento",
        detalle: "DETALLE DEL EVENTO",
        total: "Eventos creados",
        libres: "Entradas disponibles",
        confirmadas: "Entradas confirmadas",
        reservar: "Reservar entrada",
        reservas: "Reservas del evento",
        nombre: "Nombre del evento",
        ejemplo: "Ej. Encuentro de música",
        ilustracion: "Los mejores momentos se comparten",
        sinCupo: "Las entradas están agotadas.",
        creada: "El evento ya está creado.",
        nota: "Definí el lugar, la fecha y cuántas personas pueden asistir.",
    },
};
let textos;
let solicitudVisible = null;
function mensajeError(error) {
    return (
        {
            400: "Revisá los datos ingresados e intentá nuevamente.",
            403: "Esta acción solo se puede realizar desde la página del organizador.",
            404: "No encontramos esa referencia en este espacio.",
            409: "Ya existe una reserva activa para esa persona o las inscripciones están cerradas.",
            422: "Revisá los campos del formulario.",
            429: "Hay muchas solicitudes. Esperá unos segundos e intentá nuevamente.",
            502: "No pudimos conectar con el servicio de reservas.",
            503: "El servicio está temporalmente fuera de alcance. Volvé a intentar en unos momentos.",
        }[error.status] ||
        "No pudimos completar la solicitud. Revisá tu conexión y volvé a intentar."
    );
}

const capitalizar = (texto) => texto.charAt(0).toUpperCase() + texto.slice(1);

async function pedir(url, { metodo = "GET", cuerpo } = {}) {
    const respuesta = await fetch(url, {
        method: metodo,
        cache: "no-store",
        signal: AbortSignal.timeout(30000),
        headers:
            { ...(cuerpo !== undefined ? { "Content-Type": "application/json" } : {}), ...(metodo !== "GET" && sesion ? { "X-CSRF-Token": sesion.csrf } : {}) },
        body: cuerpo !== undefined ? JSON.stringify(cuerpo) : undefined,
    });
    const esJson = (respuesta.headers.get("content-type") || "").includes(
        "json",
    );
    const datos = esJson ? await respuesta.json() : null;

    if (respuesta.status === 401) location.replace("/login.html");
    if (!respuesta.ok) {
        throw Object.assign(
            new Error(datos?.mensaje || datos?.error || `HTTP ${respuesta.status}`),
            { status: respuesta.status },
        );
    }
    return { status: respuesta.status, datos };
}

function tostada(texto, tipo = "info", ms = 4500) {
    const el = h(
        "div",
        {
            clase: `tostada ${tipo}`,
            role: tipo === "error" ? "alert" : "status",
        },
        texto,
    );
    $("tostadas").append(el);
    setTimeout(() => el.remove(), ms);
}

// --- Formato -------------------------------------------------------------

const formatoFecha = new Intl.DateTimeFormat("es-AR", {
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
});

function textoMetadata(metadata) {
    if (!metadata) return "";
    return config.campos
        .map((campo) => {
            const valor = metadata[campo.clave];
            if (typeof valor !== "string" || !valor) return null;
            if (campo.tipo === "fecha") {
                const fecha = new Date(`${valor}T00:00`);
                return Number.isNaN(fecha.getTime())
                    ? valor
                    : formatoFecha.format(fecha);
            }
            return valor;
        })
        .filter(Boolean)
        .join(" · ");
}

function chip(estadoReserva, cantidad) {
    const texto =
        cantidad === undefined
            ? ESTADOS_PERSONA[estadoReserva] || "En proceso"
            : `${cantidad} ${ETIQUETAS[estadoReserva].toLowerCase()}`;
    return h("span", { clase: `chip ${estadoReserva}` }, texto);
}

function barra(ocupados, capacidad, clase = "") {
    const relleno = h("span");
    relleno.style.width = `${capacidad ? Math.min(100, (ocupados / capacidad) * 100) : 0}%`;
    return h("div", { clase: `barra-progreso ${clase}` }, relleno);
}

function insignia(estadoActividad) {
    return h(
        "span",
        { clase: `insignia ${estadoActividad}` },
        estadoActividad === "abierta" ? "Abierta" : "Cerrada",
    );
}

// --- Estado general ------------------------------------------------------

function pintarTenant() {
    const { tenant } = estado;
    const problema = !tenant.configurado || Boolean(tenant.error);
    $("sincronizacion").textContent = !tenant.configurado
        ? "Preparación pendiente"
        : tenant.error
          ? "Actualización pendiente"
          : "Al día";
    $("sincronizacion").className = "pastilla " + (problema ? "alerta" : "ok");
    $("aviso").textContent = !tenant.configurado
        ? "Este espacio todavía no está listo para recibir reservas. Consultá al administrador para completar la preparación."
        : "No pudimos actualizar las reservas. La información visible puede estar desactualizada; volveremos a intentarlo automáticamente.";
    $("aviso").classList.toggle("oculto", !problema);
    $("nueva").disabled = !tenant.configurado;
    $("tenant").textContent = tenant.nombre
        ? "Organización: " + tenant.nombre
        : "Configuración pendiente";
    const actividades = estado.actividades;
    $("total-actividades").textContent = actividades.length;
    $("total-libres").textContent = actividades
        .filter((a) => a.estado === "abierta")
        .reduce((n, a) => n + a.cupos_disponibles, 0);
    $("total-confirmadas").textContent = actividades.reduce(
        (n, a) => n + (a.conteo?.confirmada || 0),
        0,
    );
    $("resumen-abiertas").textContent =
        actividades.filter((a) => a.estado === "abierta").length +
        " con inscripciones abiertas";
}

function tarjeta(actividad) {
    const ocupados = actividad.capacidad - actividad.cupos_disponibles;
    return h(
        "button",
        {
            type: "button",
            clase: "tarjeta",
            onclick: () => abrirDetalle(actividad.id),
            "aria-label": "Ver " + actividad.nombre,
        },
        h(
            "p",
            { clase: "ceja" },
            config.id === "canchas" ? "FÚTBOL 5" : "ENCUENTROS QUE CONECTAN",
        ),
        h(
            "div",
            { clase: "tarjeta-cabecera" },
            h("h3", {}, actividad.nombre),
            insignia(actividad.estado),
        ),
        h(
            "p",
            { clase: "sutil" },
            textoMetadata(actividad.metadata) ||
                (config.id === "canchas"
                    ? "Cancha y horario a confirmar"
                    : "Lugar y fecha a confirmar"),
        ),
        barra(ocupados, actividad.capacidad),
        h(
            "p",
            { clase: "cupos" },
            h("strong", {}, actividad.cupos_disponibles),
            " de " +
                actividad.capacidad +
                (config.id === "canchas"
                    ? " lugares libres"
                    : " entradas disponibles"),
        ),
        h(
            "div",
            { clase: "tarjeta-pie" },
            h(
                "span",
                {},
                actividad.estado !== "abierta"
                    ? "Inscripciones cerradas"
                    : actividad.cupos_disponibles === 0
                      ? config.id === "canchas"
                          ? "Equipo completo"
                          : "Entradas agotadas"
                      : "Ver disponibilidad",
            ),
            h("span", { "aria-hidden": "true" }, "↗"),
        ),
    );
}

function pintarActividades() {
    const filtro = $("filtro-texto").value.trim().toLocaleLowerCase("es");
    const tipo = $("filtro-estado").value;
    const firma = JSON.stringify(estado.actividades) + filtro + tipo;
    if (firma === firmaLista) return;
    firmaLista = firma;

    const contenedor = $("actividades");
    if (estado.actividades.length === 0) {
        $("cantidad-actividades").textContent = "0";
        contenedor.replaceChildren(
            h(
                "div",
                { clase: "vacio" },
                h("p", {}, `Todavía no hay ${config.actividad.plural}.`),
                h(
                    "p",
                    { clase: "sutil" },
                    esAdmin() ? `Usá “${textos.nueva}” para empezar a organizar tus reservas.` : "Cuando se publiquen nuevas actividades, vas a poder anotarte acá.",
                ),
            ),
        );
        return;
    }
    const filtradas = estado.actividades.filter((a) => {
        const coincide = (a.nombre + " " + textoMetadata(a.metadata))
            .toLocaleLowerCase("es")
            .includes(filtro);
        return (
            coincide &&
            (tipo === "todas" ||
                (tipo === "disponibles" &&
                    a.estado === "abierta" &&
                    a.cupos_disponibles > 0) ||
                (tipo === "completas" && a.cupos_disponibles === 0) ||
                (tipo === "cerradas" && a.estado === "cerrada"))
        );
    });
    $("cantidad-actividades").textContent =
        filtradas.length + " de " + estado.actividades.length;
    contenedor.replaceChildren(
        ...(filtradas.length
            ? filtradas.map(tarjeta)
            : [
                  h(
                      "div",
                      { clase: "vacio" },
                      h("p", {}, "No encontramos resultados con esos filtros."),
                      h(
                          "p",
                          {},
                          "Probá otro nombre o cambiá la disponibilidad.",
                      ),
                  ),
              ]),
    );
}

function itemWebhook(webhook) {
    const hora = new Date(webhook.recibido_en).toLocaleTimeString("es-AR");

    if (!webhook.valido) {
        return h(
            "li",
            { clase: "webhook invalido" },
            h("span", { clase: "hora" }, hora),
            h("span", { clase: "chip fallida" }, "rechazado"),
            h(
                "span",
                { clase: "quien" },
                "La notificación no pudo verificarse.",
            ),
        );
    }

    const actividad = estado.actividades.find(
        (a) => a.id === webhook.actividad_id,
    );
    return h(
        "li",
        { clase: "webhook" },
        h("span", { clase: "hora" }, hora),
        chip(webhook.tipo.replace("reserva.", "")),
        h("span", { clase: "quien" }, webhook.participante),
        h(
            "span",
            { clase: "sutil donde" },
            `${actividad?.nombre || "Actualizando actividad"}${webhook.aplicado ? "" : " · ya registrada"}`,
        ),
    );
}

function pintarWebhooks() {
    const { validos, rechazados } = estado.recibidos;
    $("contador-webhooks").textContent =
        `${validos} válidos${rechazados ? ` · ${rechazados} rechazados` : ""}`;

    const firma =
        JSON.stringify(
            estado.webhooks.map((w) => [w.recibido_en, w.webhook_id]),
        ) + firmaLista.length;
    if (firma === firmaWebhooks) return;
    firmaWebhooks = firma;

    $("webhooks").replaceChildren(
        ...(estado.webhooks.length
            ? estado.webhooks.map(itemWebhook)
            : [
                  h(
                      "li",
                      { clase: "vacio sutil" },
                      "Todavía no hay novedades. Acá vas a ver las confirmaciones y cancelaciones.",
                  ),
              ]),
    );
}

async function actualizar() {
    if (actualizacion) return actualizacion;
    actualizacion = (async () => {
        $("actualizar").disabled = true;
        try {
            estado = (await pedir("/api/estado")).datos;
            pintarTenant();
            pintarActividades();
            if (esAdmin()) pintarWebhooks();
            else await pintarPropias();
            if (detalleId) await refrescarDetalle();
        } catch {
            $("sincronizacion").textContent = "Sin conexión";
            $("sincronizacion").className = "pastilla alerta";
            $("aviso").textContent =
                "No pudimos conectar con este espacio. Los datos visibles pueden estar desactualizados. Volveremos a intentar automáticamente.";
            $("aviso").classList.remove("oculto");
            $("boton-reservar").disabled = true;
        } finally {
            $("actualizar").disabled = false;
        }
    })();
    try {
        await actualizacion;
    } finally {
        actualizacion = null;
    }
}

// --- Detalle de una actividad --------------------------------------------

async function abrirDetalle(id) {
    detalleId = id;
    ultimaActividadDetalle = null;
    $("boton-reservar").disabled = true;
    pestana = "confirmada";
    visiblesReservas = 50;
    firmaDetalle = "";
    $("resultado-reserva").textContent = "";
    solicitudVisible = null;
    if (await refrescarDetalle()) {
        if (!$("dialogo-detalle").open) $("dialogo-detalle").showModal();
        $("participante").focus();
    }
}

async function refrescarDetalle() {
    const id = detalleId;
    if (!id) return false;
    try {
        const { datos } = await pedir("/api/actividades/" + id);
        if (detalleId !== id) return false;
        ultimaActividadDetalle = datos.actividad;
        pintarDetalle(datos);
        return true;
    } catch (error) {
        if (detalleId !== id) return false;
        tostada(mensajeError(error), "error");
        if (!$("dialogo-detalle").open) detalleId = null;
        $("boton-reservar").disabled = true;
        firmaDetalle = "";
        return false;
    }
}

// Se vuelve a pintar solo si algo cambió: así un clic en "Cancelar" no cae
// sobre un botón que se acaba de reemplazar.
function pintarDetalle(datos) {
    const firma =
        JSON.stringify(datos) +
        pestana +
        visiblesReservas +
        reservando +
        cambiandoEstado;
    if (firma === firmaDetalle) return;
    firmaDetalle = firma;

    const { actividad, reservas } = datos;
    const ultima =
        solicitudVisible?.actividad_id === actividad.id &&
        reservas.find((r) => r.id === solicitudVisible.id);
    if (ultima && ultima.estado !== solicitudVisible.estado) {
        solicitudVisible.estado = ultima.estado;
        $("resultado-reserva").textContent =
            ultima.estado === "confirmada"
                ? config.id === "canchas"
                    ? "¡Listo! " +
                      ultima.participante +
                      " tiene su lugar en el equipo."
                    : "¡Listo! La entrada de " +
                      ultima.participante +
                      " está confirmada."
                : ultima.estado === "rechazada"
                  ? "No se pudo asignar el lugar: se agotó la disponibilidad o se cerraron las inscripciones."
                  : ultima.estado === "cancelada"
                    ? "La reserva fue cancelada."
                    : ultima.estado === "fallida"
                      ? "No pudimos procesar la solicitud. Podés volver a intentar."
                      : "Estamos procesando la solicitud.";
    }
    const ocupados = actividad.capacidad - actividad.cupos_disponibles;
    const { conteo } = actividad;

    $("detalle-nombre").replaceChildren(
        actividad.nombre,
        " ",
        insignia(actividad.estado),
    );
    $("detalle-meta").textContent = textoMetadata(actividad.metadata);
    $("detalle-id").textContent = actividad.id;

    const cifra = (valor, texto, clase = "") =>
        h(
            "div",
            { clase: `cifra ${clase}` },
            h("strong", {}, valor),
            h("span", {}, texto),
        );
    $("detalle-cifras").replaceChildren(
        cifra(
            `${ocupados}/${actividad.capacidad}`,
            config.capacidad.etiqueta.toLowerCase(),
        ),
        cifra(actividad.cupos_disponibles, "disponibles"),
        cifra(conteo.pendiente, "pendientes", "pendiente"),
        cifra(conteo.rechazada, "rechazadas", "rechazada"),
    );

    $("detalle-progreso").style.width =
        `${Math.min(100, (ocupados / actividad.capacidad) * 100)}%`;

    const propiaActiva = !esAdmin() && reservas.some(r => ["pendiente", "confirmada"].includes(r.estado));
    const abierta = actividad.estado === "abierta" && !propiaActiva;
    $("boton-reservar").disabled =
        !abierta || actividad.cupos_disponibles <= 0 || reservando;
    $("boton-reservar").textContent = reservando
        ? "Enviando…"
        : textos.reservar;
    $("nota-reserva").textContent = propiaActiva ? "Ya solicitaste tu lugar. Podés seguir el estado en tus reservas." : !abierta
        ? "Las inscripciones están cerradas."
        : actividad.cupos_disponibles <= 0
          ? textos.sinCupo
          : esAdmin() ? "Ingresá la persona y esperá la confirmación de su lugar." : "Tu solicitud se confirma cuando el servicio asigna el lugar.";
    $("participante").disabled =
        !abierta || actividad.cupos_disponibles <= 0 || reservando;
    $("boton-estado").disabled = cambiandoEstado;
    $("boton-estado").textContent = abierta
        ? "Cerrar inscripción"
        : "Abrir inscripción";

    $("pestanas").replaceChildren(
        ...Object.keys(ETIQUETAS)
            .filter((e) => conteo[e] > 0 || e === "confirmada")
            .map((e) =>
                h(
                    "button",
                    {
                        type: "button",
                        "aria-pressed": e === pestana ? "true" : "false",
                        clase: `pestana${e === pestana ? " activa" : ""}`,

                        onclick: () => {
                            pestana = e;
                            visiblesReservas = 50;
                            refrescarDetalle();
                        },
                    },
                    `${ETIQUETAS[e]} (${conteo[e]})`,
                ),
            ),
    );

    const filtradas = reservas.filter((r) => r.estado === pestana);
    const visibles = filtradas.slice(0, visiblesReservas);
    $("ver-mas").hidden = filtradas.length <= visibles.length;
    $("detalle-reservas").replaceChildren(
        ...[...visibles.map((reserva) =>
            h(
                "li",
                { clase: "reserva" },
                h("span", { clase: "quien" }, reserva.participante),
                chip(reserva.estado),
                h(
                    "span",
                    { clase: "sutil" },
                    new Date(reserva.creado_en).toLocaleTimeString("es-AR"),
                ),
                reserva.estado === "confirmada" ||
                    reserva.estado === "pendiente"
                    ? h(
                          "button",
                          {
                              type: "button",
                              clase: "boton enlace",
                              onclick: () => cancelar(reserva),
                              disabled: cancelando.has(reserva.id),
                          },
                          cancelando.has(reserva.id)
                              ? "Cancelando…"
                              : "Cancelar",
                      )
                    : h("span"),
            ),
        ),
        filtradas.length > visibles.length
            ? h(
                  "li",
                  { clase: "sutil mas" },
                  `y ${filtradas.length - visibles.length} más`,
              )
            : null,
        filtradas.length === 0
            ? h(
                  "li",
                  { clase: "sutil mas" },
                  "Todavía no hay reservas en este estado.",
              )
            : null,
        ].filter(elemento => elemento !== null),
    );
}

// La clave de idempotencia se genera una vez por intento: los reintentos
// ante errores de red, 429 o 503 la repiten y el servicio no duplica.
async function reservar(evento) {
    evento.preventDefault();
    if (esAdmin()) return;
    const participante = esAdmin() ? $("participante").value.trim() : sesion.usuario.participante;
    const id = detalleId;
    if (
        !participante ||
        !id ||
        reservando ||
        !ultimaActividadDetalle ||
        ultimaActividadDetalle.estado !== "abierta" ||
        ultimaActividadDetalle.cupos_disponibles <= 0
    )
        return;
    const intentoId = id + ":" + participante;
    if (!intentos.has(intentoId))
        intentos.set(intentoId, crypto.randomUUID().replaceAll("-", ""));
    const clave = intentos.get(intentoId);
    reservando = true;
    firmaDetalle = "";
    $("boton-reservar").disabled = true;
    $("boton-reservar").textContent = "Enviando…";
    const salida = $("resultado-reserva");
    try {
        const { datos } = await pedir("/api/actividades/" + id + "/reservas", {
            metodo: "POST",
            cuerpo: { ...(esAdmin() ? { participante } : {}), clave },
        });
        intentos.delete(intentoId);
        if (detalleId === id) {
            solicitudVisible = { ...datos, actividad_id: id };
            salida.textContent =
                datos.estado === "confirmada"
                    ? config.id === "canchas"
                        ? "¡Listo! " +
                          participante +
                          " tiene su lugar en el equipo."
                        : "¡Listo! La entrada de " +
                          participante +
                          " está confirmada."
                    : datos.estado === "pendiente"
                      ? "Recibimos la solicitud de " +
                        participante +
                        ". Esperá la confirmación de su lugar."
                      : "La solicitud de " +
                        participante +
                        " está " +
                        (
                            ESTADOS_PERSONA[datos.estado] || "en proceso"
                        ).toLowerCase() +
                        ".";
            $("participante").value = "";
        } else tostada("La solicitud de " + participante + " fue recibida.");
    } catch (error) {
        if (detalleId === id)
            salida.textContent =
                mensajeError(error) +
                " Si reintentás para la misma persona, verificaremos la misma solicitud.";
        else tostada(mensajeError(error), "error");
    } finally {
        reservando = false;
        firmaDetalle = "";
        await actualizar();
    }
}

async function cancelar(reserva) {
    if (
        cancelando.has(reserva.id) ||
        !confirm("¿Querés cancelar la reserva de " + reserva.participante + "?")
    )
        return;
    cancelando.add(reserva.id);
    try {
        await pedir("/api/reservas/" + reserva.id + "/cancelacion", {
            metodo: "POST",
            cuerpo: {},
        });
        tostada(
            "Recibimos la cancelación de " +
                reserva.participante +
                ". El estado se actualizará al procesarse.",
        );
    } catch (error) {
        tostada(mensajeError(error), "error");
    } finally {
        cancelando.delete(reserva.id);
        firmaDetalle = "";
        await actualizar();
    }
}

async function cambiarEstado() {
    const id = detalleId;
    const actual = ultimaActividadDetalle;
    if (!id || !actual || cambiandoEstado) return;
    cambiandoEstado = true;
    $("boton-estado").disabled = true;
    try {
        await pedir("/api/actividades/" + id, {
            metodo: "PATCH",
            cuerpo: {
                estado: actual.estado === "abierta" ? "cerrada" : "abierta",
            },
        });
        tostada(
            actual.estado === "abierta"
                ? "Las inscripciones quedaron cerradas."
                : "Las inscripciones están abiertas nuevamente.",
        );
    } catch (error) {
        tostada(mensajeError(error), "error");
    } finally {
        cambiandoEstado = false;
        firmaDetalle = "";
        await actualizar();
    }
}

// --- Alta ----------------------------------------------------------------

function armarCampos() {
    const hoy = new Date();
    const fecha = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, "0")}-${String(hoy.getDate()).padStart(2, "0")}`;
    const hora = `${String(Math.min(23, hoy.getHours() + 1)).padStart(2, "0")}:00`;

    $("campos").replaceChildren(
        ...config.campos.map((campo) => {
            let control;
            if (campo.tipo === "opciones") {
                control = h(
                    "select",
                    { name: campo.clave },
                    ...campo.opciones.map((o) => h("option", { value: o }, o)),
                );
            } else {
                const tipos = { fecha: "date", hora: "time", texto: "text" };
                control = h("input", {
                    name: campo.clave,
                    type: tipos[campo.tipo],
                    maxlength: campo.tipo === "texto" ? "80" : null,
                });
                if (campo.tipo === "fecha") control.value = fecha;
                if (campo.tipo === "hora") control.value = hora;
            }
            return h("label", {}, campo.etiqueta, " ", control);
        }),
    );
}

function abrirNueva() {
    const form = $("form-nueva");
    form.reset();
    armarCampos();
    form.elements.capacidad.value = config.capacidad.porDefecto;
    $("error-nueva").textContent = "";
    $("dialogo-nueva").showModal();
}

async function crear(evento) {
    evento.preventDefault();
    const form = $("form-nueva");
    if (creando) return;
    creando = true;
    $("crear-actividad").disabled = true;
    $("error-nueva").textContent = "";
    const metadata = Object.fromEntries(
        config.campos.map((c) => [c.clave, form.elements[c.clave].value]),
    );

    try {
        const { datos } = await pedir("/api/actividades", {
            metodo: "POST",
            cuerpo: {
                nombre: form.elements.nombre.value,
                capacidad: Number(form.elements.capacidad.value),
                metadata,
            },
        });
        $("dialogo-nueva").close();
        tostada(textos.creada, "ok");
        await actualizar();
        abrirDetalle(datos.id);
    } catch (error) {
        $("error-nueva").textContent = mensajeError(error);
    } finally {
        creando = false;
        $("crear-actividad").disabled = false;
    }
}

async function buscar(evento) {
    evento.preventDefault();
    const id = $("buscar-id").value.trim();
    if (id) await abrirDetalle(id);
}

async function pintarPropias() {
    const reservas = (await pedir("/api/mis-reservas")).datos;
    $("mis-lista").replaceChildren(...(reservas.length ? reservas.map(r => h("li", { clase: "mi-reserva" },
        h("strong", { clase: "mi-reserva-nombre" }, r.nombre_actividad), chip(r.estado),
        ["pendiente", "confirmada"].includes(r.estado) ? h("button", {type:"button", clase:"boton enlace", onclick: async () => { await cancelar(r); await actualizar(); }}, "Cancelar") : null
    )) : [h("li", {}, "Todavía no tenés reservas en este espacio.")]));
}

// --- Arranque ------------------------------------------------------------

async function iniciar() {
    config = (await pedir("/api/config")).datos;
    sesion = (await pedir("/auth/me")).datos;

    textos = DOMINIOS[config.id];
    if (!textos) throw Error("Perfil no disponible");
    document.body.classList.add(config.id);
    for (const [id, valor] of Object.entries({
        ceja: textos.ceja,
        presentacion: textos.presentacion,
        descripcion: textos.descripcion,
        "detalle-ilustracion": textos.ilustracion,
        "titulo-actividades": textos.catalogo,
        "etiqueta-total": textos.total,
        "etiqueta-libres": textos.libres,
        "etiqueta-confirmados": textos.confirmadas,
        "titulo-nueva": textos.nueva,
        "etiqueta-nombre": textos.nombre,
        "nota-nueva": textos.nota,
        "titulo-reserva": textos.reservar,
        "boton-reservar": textos.reservar,
        "detalle-ceja": textos.detalle,
        "titulo-reservas": textos.reservas,
        "etiqueta-participante": capitalizar(config.participante.singular),
        "pie-marca": config.nombre + " · Gestión de reservas",
    }))
        $(id).textContent = valor;
    $("nuevo-nombre").placeholder = textos.ejemplo;
    $("actualizar").addEventListener("click", actualizar);
    $("filtro-texto").addEventListener(
        "input",
        () => estado && pintarActividades(),
    );
    $("filtro-estado").addEventListener(
        "change",
        () => estado && pintarActividades(),
    );
    $("ver-mas").addEventListener("click", () => {
        visiblesReservas += 50;
        refrescarDetalle();
    });
    document.title = config.nombre + " · " + config.titulo;
    $("nombre").textContent = config.nombre;
    $("titulo").textContent = config.titulo;

    $("nueva").textContent = textos.nueva;
    $("titulo-nueva").textContent = textos.nueva;
    $("etiqueta-capacidad").textContent = config.capacidad.etiqueta;
    $("participante").placeholder =
        `${capitalizar(config.participante.singular)}, por ejemplo ${config.participante.ejemplo}`;

    $("nueva").addEventListener("click", abrirNueva);
    $("form-nueva").addEventListener("submit", crear);
    $("form-reserva").addEventListener("submit", reservar);
    $("boton-estado").addEventListener("click", cambiarEstado);
    $("buscar").addEventListener("submit", buscar);

    $("dialogo-detalle").addEventListener("close", () => {
        detalleId = null;
        ultimaActividadDetalle = null;
    });
    for (const boton of document.querySelectorAll("[data-cerrar]")) {
        boton.addEventListener("click", () => boton.closest("dialog").close());
    }

    $("persona").textContent = sesion.usuario.usuario;
    $("salir").addEventListener("click", async () => { await pedir("/auth/logout", { metodo: "POST", cuerpo: {} }); location.replace("/login.html"); });
    document.querySelector(".agregar-reserva").hidden = esAdmin();
    if (!esAdmin()) {
        $("nueva").hidden = true;
        $("boton-estado").hidden = true;
        document.querySelector(".lateral").hidden = true;
        document.querySelector(".resumen").hidden = true;
        $("participante").closest("label").hidden = true;
        $("participante").required = false;
        $("mis-reservas").hidden = false;
        $("mis-titulo").textContent = config.id === "canchas" ? "Mis turnos" : "Mis entradas";
        textos = { ...textos, reservar: config.id === "canchas" ? "Anotarme" : "Reservar mi entrada" };
        $("titulo-reserva").textContent = textos.reservar;
        $("titulo-reservas").textContent = "Mis solicitudes";
        $("descripcion").textContent = config.id === "canchas" ? "Elegí un partido, anotate y seguí la confirmación de tu lugar." : "Elegí un evento, reservá tu entrada y seguí su confirmación.";
    }
    const ciclo = async () => {
        if (!document.hidden) await actualizar();
        setTimeout(ciclo, 5000);
    };
    ciclo();
}

iniciar().catch(() => {
    $("aviso").textContent =
        "No pudimos abrir este espacio. Recargá la página para volver a intentar.";
    $("aviso").classList.remove("oculto");
    $("nueva").disabled = true;
});
