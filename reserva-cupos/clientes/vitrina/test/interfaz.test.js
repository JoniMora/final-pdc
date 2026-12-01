const test = require("node:test"),
    assert = require("node:assert/strict"),
    fs = require("node:fs"),
    path = require("node:path");
const { JSDOM } = require("jsdom");
const { perfil } = require("../src/perfiles");
const publicos = path.join(__dirname, "../public");
const ID = "019a0000-0000-7000-8000-000000000001";
async function esperar(fn) {
    for (let i = 0; i < 150; i++) {
        if (fn()) return;
        await new Promise((r) => setImmediate(r));
    }
    assert.fail("La pantalla no alcanzó el estado esperado");
}
async function pantalla(t, dominio, rol="administrador") {
    const dom = new JSDOM(
        fs.readFileSync(path.join(publicos, "index.html"), "utf8"),
        {
            url: "https://" + dominio + ".test/",
            runScripts: "outside-only",
            pretendToBeVisual: true,
        },
    );
    t.after(() => dom.window.close());
    const w = dom.window;
    w.AbortSignal = AbortSignal;
    w.confirm = () => true;
    w.HTMLDialogElement.prototype.showModal = function () {
        this.open = true;
    };
    w.HTMLDialogElement.prototype.close = function () {
        this.open = false;
        this.dispatchEvent(new w.Event("close"));
    };
    w.setTimeout = () => 1;
    const cfg = perfil(dominio),
        reservas = [],
        llamadas = [],
        control = { fallarReserva: false, fallarEstado: false, nuevas: 0 };
    const actividad = {
        id: ID,
        nombre: "Encuentro <img src=x onerror=alert(1)>",
        capacidad: 10,
        cupos_disponibles: 3,
        estado: "abierta",
        metadata:
            dominio === "canchas"
                ? { cancha: "Cancha 2", fecha: "2026-12-10", hora: "20:00" }
                : {
                      lugar: "Teatro Central",
                      fecha: "2026-12-10",
                      hora: "20:00",
                  },
        conteo: {
            confirmada: 7,
            pendiente: 0,
            rechazada: 0,
            cancelada: 0,
            fallida: 0,
        },
    };
    const estado = {
        tenant: {
            configurado: true,
            nombre: cfg.nombre,
            id: "t1",
            error: null,
        },
        actividades: [actividad],
        webhooks: [],
        recibidos: { validos: 0, rechazados: 0 },
    };
    w.fetch = async (url, opciones = {}) => {
        llamadas.push({ url, ...opciones });
        let datos,
            status = 200;
        if (url === "/auth/me") datos = {usuario:{usuario:"persona",rol,participante:"jugador-1"},csrf:"csrf-prueba"};
        else if (url === "/api/mis-reservas") datos = reservas;
        else if (url === "/api/config") datos = cfg;
        else if (url === "/api/estado") {
            if (control.fallarEstado) throw Error("red");
            datos = estado;
        } else if (url === "/api/actividades" && opciones.method === "POST") {
            control.nuevas++;
            datos = { ...actividad, ...JSON.parse(opciones.body) };
            status = 201;
        } else if (url.endsWith("/reservas")) {
            if (control.fallarReserva) throw Error("red");
            const b = JSON.parse(opciones.body);
            datos = {
                id: "r1",
                actividad_id: ID,
                participante: b.participante,
                estado: "pendiente",
                creado_en: new Date().toISOString(),
            };
            reservas.push(datos);
            actividad.conteo.pendiente++;
            status = 202;
        } else if (url.endsWith("/cancelacion")) {
            reservas[0].estado = "cancelada";
            datos = reservas[0];
            status = 202;
        } else if (
            url === "/api/actividades/" + ID &&
            opciones.method === "PATCH"
        ) {
            actividad.estado = JSON.parse(opciones.body).estado;
            datos = actividad;
        } else if (url === "/api/actividades/" + ID)
            datos = { actividad, reservas };
        else throw Error("Ruta inesperada " + url);
        return {
            status,
            ok: true,
            headers: new Headers({ "content-type": "application/json" }),
            json: async () => structuredClone(datos),
        };
    };
    w.eval(fs.readFileSync(path.join(publicos, "app.js"), "utf8"));
    const $ = (id) => w.document.getElementById(id);
    await esperar(
        () =>
            $("sincronizacion").textContent === "Al día" &&
            !$("actualizar").disabled,
    );
    async function refrescar() {
        const n = llamadas.length;
        $("actualizar").click();
        await esperar(() => llamadas.length > n && !$("actualizar").disabled);
    }
    async function abrir() {
        w.document.querySelector(".tarjeta").click();
        await esperar(() => $("dialogo-detalle").open);
    }
    return {
        w,
        $,
        estado,
        actividad,
        reservas,
        llamadas,
        control,
        abrir,
        refrescar,
    };
}
for (const dominio of ["canchas", "eventos"]) {
    test(dominio + ": identidad, cupos, filtros y texto seguro", async (t) => {
        const { w, $ } = await pantalla(t, dominio);
        assert.equal(w.document.body.classList.contains(dominio), true);
        assert.match(
            $("presentacion").textContent,
            dominio === "canchas" ? /partido/ : /momentos/,
        );
        assert.equal($("total-libres").textContent, "3");
        assert.equal($("total-confirmadas").textContent, "7");
        assert.match(
            $("actividades").textContent,
            dominio === "canchas" ? /Cancha 2/ : /Teatro Central/,
        );
        assert.equal(w.document.querySelector(".tarjeta img"), null);
        $("filtro-texto").value = "inexistente";
        $("filtro-texto").dispatchEvent(new w.Event("input"));
        assert.match($("actividades").textContent, /No encontramos/);
        $("filtro-texto").value = "";
        $("filtro-texto").dispatchEvent(new w.Event("input"));
        assert.equal(w.document.querySelectorAll(".tarjeta").length, 1);
        $("filtro-estado").value = "completas";
        $("filtro-estado").dispatchEvent(new w.Event("change"));
        assert.equal(w.document.querySelectorAll(".tarjeta").length, 0);
    });
    test(
        dominio + ": alta con metadata y protección del doble envío",
        async (t) => {
            const { w, $, llamadas, control } = await pantalla(t, dominio);
            $("nueva").click();
            assert.equal($("dialogo-nueva").open, true);
            assert.ok(
                w.document.querySelector(
                    dominio === "canchas"
                        ? "select[name=cancha]"
                        : "input[name=lugar]",
                ),
            );
            const f = $("form-nueva");
            f.elements.nombre.value = "Mi encuentro";
            f.elements.capacidad.value = "10";
            f.dispatchEvent(new w.Event("submit", { cancelable: true }));
            f.dispatchEvent(new w.Event("submit", { cancelable: true }));
            await esperar(
                () => control.nuevas === 1 && !$("crear-actividad").disabled,
            );
            const body = JSON.parse(
                llamadas.find(
                    (x) => x.url === "/api/actividades" && x.method === "POST",
                ).body,
            );
            assert.equal(body.nombre, "Mi encuentro");
            assert.equal(body.capacidad, 10);
            assert.ok(
                Object.hasOwn(
                    body.metadata,
                    dominio === "canchas" ? "cancha" : "lugar",
                ),
            );
        },
    );
    test(dominio + ": administrador gestiona sin reservar manualmente", async t => {
        const {w,$,abrir,llamadas,actividad}=await pantalla(t,dominio);
        await abrir();
        assert.equal(w.document.querySelector(".agregar-reserva").hidden,true);
        assert.equal($("detalle-reservas").textContent.includes("null"), false);
        assert.equal([...$("detalle-reservas").childNodes].every(n => n.nodeType === 1), true);
        $("form-reserva").dispatchEvent(new w.Event("submit",{cancelable:true}));
        await new Promise(r=>setImmediate(r));
        assert.equal(llamadas.some(x=>x.url.endsWith("/reservas")),false);
        $("boton-estado").click();
        await esperar(()=>actividad.estado === "cerrada" && !$("boton-estado").disabled && !$("actualizar").disabled);
        await new Promise(r=>setImmediate(r));
    });
}
test("sin cupos y reintento de red con la misma clave", async (t) => {
    const { w, $, abrir, refrescar, actividad, control, llamadas, reservas } =
        await pantalla(t, "eventos", "asistente");
    await abrir();
    actividad.cupos_disponibles = 0;
    await refrescar();
    assert.equal($("boton-reservar").disabled, true);
    assert.match($("nota-reserva").textContent, /agotadas/);
    actividad.cupos_disponibles = 1;
    await refrescar();
    control.fallarReserva = true;
    $("participante").value = "Ana";
    $("form-reserva").dispatchEvent(
        new w.Event("submit", { cancelable: true }),
    );
    await esperar(
        () =>
            $("resultado-reserva").textContent.includes("reintentás") &&
            !$("boton-reservar").disabled,
    );
    control.fallarReserva = false;
    $("form-reserva").dispatchEvent(
        new w.Event("submit", { cancelable: true }),
    );
    await esperar(() => reservas.length === 1 && !$("actualizar").disabled);
    await new Promise(r=>setImmediate(r));
    const posts = llamadas.filter(
        (x) => x.url.endsWith("/reservas") && x.method === "POST",
    );
    assert.equal(posts.length, 2);
    assert.equal(
        JSON.parse(posts[0].body).clave,
        JSON.parse(posts[1].body).clave,
    );
});
test("más de cien reservas accesibles y aviso de desconexión", async (t) => {
    const { w, $, reservas, abrir, refrescar, control } = await pantalla(
        t,
        "canchas",
    );
    for (let i = 0; i < 120; i++)
        reservas.push({
            id: "r" + i,
            participante: "Jugador " + i,
            estado: "confirmada",
            creado_en: new Date().toISOString(),
        });
    await abrir();
    assert.equal(w.document.querySelectorAll(".reserva").length, 50);
    assert.equal($("ver-mas").hidden, false);
    $("ver-mas").click();
    await esperar(() => w.document.querySelectorAll(".reserva").length === 100);
    $("ver-mas").click();
    await esperar(() => w.document.querySelectorAll(".reserva").length === 120);
    assert.equal($("ver-mas").hidden, true);
    control.fallarEstado = true;
    await refrescar();
    assert.equal($("aviso").classList.contains("oculto"), false);
    assert.equal($("boton-reservar").disabled, true);
    assert.match($("aviso").textContent, /desactualizados/);
});

for(const dominio of ["canchas","eventos"]) test(dominio+": usuario reserva para sí y ve sus solicitudes",async t=>{
 const {$,w,abrir,llamadas,reservas,refrescar}=await pantalla(t,dominio,dominio==="canchas"?"jugador":"asistente");
 assert.equal($("nueva").hidden,true);assert.equal($("boton-estado").hidden,true);
 assert.equal(w.document.querySelector(".lateral").hidden,true);assert.equal($("mis-reservas").hidden,false);
 await abrir();assert.equal($("participante").closest("label").hidden,true);
 $("form-reserva").dispatchEvent(new w.Event("submit",{cancelable:true}));
 await esperar(()=>llamadas.some(x=>x.url.endsWith("/reservas")));
 const envio=llamadas.find(x=>x.url.endsWith("/reservas"));assert.equal(JSON.parse(envio.body).participante,undefined);assert.equal(envio.headers["X-CSRF-Token"],"csrf-prueba");
 await esperar(()=>reservas.length===1);await refrescar();assert.match($("mis-lista").textContent,/Pendiente/);
});

test("login: intercepta el envío sin esperar /auth/me y reconoce fallos de red de cualquier navegador", async (t) => {
    const dom = new JSDOM(fs.readFileSync(path.join(publicos, "login.html"), "utf8"), {
        url: "https://canchas.test/login.html",
        runScripts: "outside-only",
    });
    t.after(() => dom.window.close());
    const w = dom.window;
    w.AbortSignal = AbortSignal;
    w.fetch = (ruta) => {
        if (ruta === "/auth/me") return new Promise(() => {}); // nunca responde
        if (ruta === "/auth/login") return Promise.reject(new TypeError("Load failed")); // texto de Safari
        return Promise.resolve({ ok: true, json: async () => ({ id: "canchas", nombre: "Canchas" }) });
    };
    w.eval(fs.readFileSync(path.join(publicos, "acceso.js"), "utf8"));
    const $ = (s) => w.document.querySelector(s);
    $("#usuario").value = "canchas.jugador1";
    $("#password").value = "solo-prueba";
    const envio = new w.Event("submit", { bubbles: true, cancelable: true });
    $("#login").dispatchEvent(envio);
    assert.equal(envio.defaultPrevented, true);
    await esperar(() => !$("#error-login").hidden);
    assert.match($("#error-login").textContent, /No pudimos conectar/);
    assert.equal($("button").disabled, false);
    assert.equal($("button span[aria-hidden]").textContent, "→");
});
