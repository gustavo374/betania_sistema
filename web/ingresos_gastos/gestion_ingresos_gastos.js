// ============================================================================
// MÓDULO INDEPENDIENTE: GESTIÓN DE INGRESOS Y GASTOS
// Se comunica con los endpoints /movimientos/ingresos y /movimientos/gastos
// ============================================================================

// Diccionarios para mostrar etiquetas legibles al usuario en lugar de códigos internos
const ETIQUETAS_INGRESO = {
  DIEZMOS: "Diezmos",
  OFRENDAS: "Ofrendas",
  DONACIONES: "Donaciones",
  ACTIVIDADES_ESPECIALES: "Actividades especiales",
  OTROS_INGRESOS: "Otros ingresos",
};

const ETIQUETAS_SUBCATEGORIA_GASTO = {
  SERVICIOS_PUBLICOS: "Servicios públicos",
  ARRIENDO: "Arriendo",
  HONORARIOS: "Honorarios",
  NOMINA: "Nómina",
  SEGURIDAD_SOCIAL: "Seguridad social",
  MANTENIMIENTO: "Mantenimiento",
  EVENTOS: "Eventos",
  COMPRAS_OCASIONALES: "Compras ocasionales",
  AYUDAS_SOCIALES: "Ayudas sociales",
  OTROS_GASTOS: "Otros gastos",
};

// Estado interno del módulo para controlar permisos y saber si se está creando o editando
const estadoIngresosGastos = {
  puedeEditar: false,
  editandoTipo: null, // "ingreso" | "gasto" | null
  editandoId: null,
};

// Muestra u oculta formularios y columnas de edición/eliminación según si el rol es TESORERO
function configurarPermisosIngresosGastos(puedeEditar) {
  estadoIngresosGastos.puedeEditar = Boolean(puedeEditar);

  const formIngreso = document.getElementById("form-nuevo-ingreso");
  const formGasto = document.getElementById("form-nuevo-gasto");

  if (formIngreso) formIngreso.classList.toggle("oculto", !estadoIngresosGastos.puedeEditar);
  if (formGasto) formGasto.classList.toggle("oculto", !estadoIngresosGastos.puedeEditar);

  // Muestra u oculta el encabezado de columna "Acciones" en ambas tablas
  document.querySelectorAll(".col-acciones-tesorero").forEach((col) => {
    col.classList.toggle("oculto", !estadoIngresosGastos.puedeEditar);
  });

  // [NUEVO] Si se pierde permiso o se cambia de rol, asegura limpiar cualquier modo edición abierto
  if (!estadoIngresosGastos.puedeEditar) {
    cancelarEdicionIngreso();
    cancelarEdicionGasto();
  }
}
  // [NUEVO] Limpia el modo edición de ingresos y gastos y devuelve el formulario a registro nuevo
  function cancelarEdicionIngreso() {
    if(
      estadoIngresosGastos.editandoTipo === "ingreso" ||
      estadoIngresosGastos.editandoId !== null
    ){
      estadoIngresosGastos.editandoTipo = null;
      estadoIngresosGastos.editandoId = null;
    }

    const formIngreso = document.getElementById("from-nuevo-ingreso");
    const btnGuardar = document.getElementById("btn-guardar-ingreso");
    const btnCancelar = document.getElementById("btn-cancelar-ingreso");

    if (formIngreso) formIngreso.reset();
    if (btnGuardar) btnGuardar.textContent = "Guardar Ingreso";
    if (btnCancelar) btnCancelar.classList.add("oculto");
  }

  function cancelarEdicionGasto() {
    if(
      estadoIngresosGastos.editandoTipo === "gasto" ||
      estadoIngresosGastos.editandoId !== null
    ){
      estadoIngresosGastos.editandoTipo = null;
      estadoIngresosGastos.editandoId = null;
    }

    const formGasto = document.getElementById("from-nuevo-gasto");
    const btnGuardar = document.getElementById("btn-guardar-gasto");
    const btnCancelar = document.getElementById("btn-cancelar-gasto");

    if (formGasto) formGasto.reset();
    if (btnGuardar) btnGuardar.textContent = "Guardar Gasto";
    if (btnCancelar) btnCancelar.classList.add("oculto");
  }

// Consulta en paralelo ingresos y gastos aplicando filtros de fecha si fueron seleccionados
async function cargarModuloIngresosGastos() {
  const token = sessionStorage.getItem("betania_token");
  if (!token) return;

  const fechaInicio = document.getElementById("filtro-fecha-inicio")?.value || "";
  const fechaFin = document.getElementById("filtro-fecha-fin")?.value || "";

  const params = new URLSearchParams();
  if (fechaInicio) params.append("fecha_inicio", fechaInicio);
  if (fechaFin) params.append("fecha_fin", fechaFin);

  const query = params.toString() ? `?${params.toString()}` : "";

  try {
    const [respIngresos, respGastos] = await Promise.all([
      fetch(`${API_BASE_URL}/movimientos/ingresos${query}`, {
        headers: { Authorization: `Bearer ${token}` },
      }),
      fetch(`${API_BASE_URL}/movimientos/gastos${query}`, {
        headers: { Authorization: `Bearer ${token}` },
      }),
    ]);

    if (!respIngresos.ok || !respGastos.ok) {
      throw new Error("No se pudieron consultar los movimientos financieros");
    }

    const dataIngresos = await respIngresos.json();
    const dataGastos = await respGastos.json();

    renderizarTablaIngresos(dataIngresos.items, dataIngresos.total);
    renderizarTablaGastos(dataGastos.items, dataGastos.total);
  } catch (error) {
    console.error("Error cargando Ingresos y Gastos:", error);
  }
}

// Dibuja las filas de la tabla de ingresos y actualiza el total
function renderizarTablaIngresos(items, total) {
  const tbody = document.getElementById("tbody-ingresos");
  const totalEl = document.getElementById("total-ingresos-tabla");
  if (!tbody || !totalEl) return;

  totalEl.textContent = formateadorCOP.format(total);

  if (!items.length) {
    const columnas = estadoIngresosGastos.puedeEditar ? 5 : 4;
    tbody.innerHTML = `<tr><td colspan="${columnas}">Sin ingresos registrados en el período consultado.</td></tr>`;
    return;
  }

  tbody.innerHTML = items
    .map((item) => {
      const descSegura = (item.descripcion || "").replace(/'/g, "\\'");
      const celdaAcciones = estadoIngresosGastos.puedeEditar
        ? `<td>
             <button type="button" class="btn-mini" onclick="prepararEdicionIngreso(${item.id}, '${item.fecha}', '${item.categoria}', ${item.monto}, '${descSegura}')">Editar</button>
             <button type="button" class="btn-mini btn-peligro" onclick="eliminarMovimiento('ingresos', ${item.id})">Eliminar</button>
           </td>`
        : "";

      return `
        <tr>
          <td>${item.fecha}</td>
          <td>${ETIQUETAS_INGRESO[item.categoria] || item.categoria}</td>
          <td>${item.descripcion || "-"}</td>
          <td><strong>${formateadorCOP.format(item.monto)}</strong></td>
          ${celdaAcciones}
        </tr>
      `;
    })
    .join("");
}

// Dibuja las filas de la tabla de gastos y actualiza el total
function renderizarTablaGastos(items, total) {
  const tbody = document.getElementById("tbody-gastos");
  const totalEl = document.getElementById("total-gastos-tabla");
  if (!tbody || !totalEl) return;

  totalEl.textContent = formateadorCOP.format(total);

  if (!items.length) {
    const columnas = estadoIngresosGastos.puedeEditar ? 6 : 5;
    tbody.innerHTML = `<tr><td colspan="${columnas}">Sin gastos registrados en el período consultado.</td></tr>`;
    return;
  }

  tbody.innerHTML = items
    .map((item) => {
      const descSegura = (item.descripcion || "").replace(/'/g, "\\'");
      const celdaAcciones = estadoIngresosGastos.puedeEditar
        ? `<td>
             <button type="button" class="btn-mini" onclick="prepararEdicionGasto(${item.id}, '${item.fecha}', '${item.clasificacion}', '${item.subcategoria}', ${item.monto}, '${descSegura}')">Editar</button>
             <button type="button" class="btn-mini btn-peligro" onclick="eliminarMovimiento('gastos', ${item.id})">Eliminar</button>
           </td>`
        : "";

      return `
        <tr>
          <td>${item.fecha}</td>
          <td>${item.clasificacion === "FIJO" ? "Fijo" : "Variable"}</td>
          <td>${ETIQUETAS_SUBCATEGORIA_GASTO[item.subcategoria] || item.subcategoria}</td>
          <td>${item.descripcion || "-"}</td>
          <td><strong>${formateadorCOP.format(item.monto)}</strong></td>
          ${celdaAcciones}
        </tr>
      `;
    })
    .join("");
}

// [ACTUALIZADO] Carga los datos de un ingreso en el formulario y muestra el botón para cancelar edición
function prepararEdicionIngreso(id, fecha, categoria, monto, descripcion) {
  estadoIngresosGastos.editandoTipo = "ingreso";
  estadoIngresosGastos.editandoId = id;

  document.getElementById("ingreso-fecha").value = fecha;
  document.getElementById("ingreso-categoria").value = categoria;
  document.getElementById("ingreso-monto").value = monto;
  document.getElementById("ingreso-descripcion").value = descripcion;
  document.getElementById("btn-guardar-ingreso").textContent = "Actualizar Ingreso";

  // [NUEVO] Se hace visible el boton "Cancelar" al entrar en modo edicion
  const btnCancelar = document.getElementById("btn-cancelar-ingreso");
  if (btnCancelar) btnCancelar.classList.remove("oculto");
}

// [ACTUALIZADO] Carga los datos de un gasto en el formulario y muestra el botón para cancelar edición
function prepararEdicionGasto(id, fecha, clasificacion, subcategoria, monto, descripcion) {
  estadoIngresosGastos.editandoTipo = "gasto";
  estadoIngresosGastos.editandoId = id;

  document.getElementById("gasto-fecha").value = fecha;
  document.getElementById("gasto-clasificacion").value = clasificacion;
  document.getElementById("gasto-subcategoria").value = subcategoria;
  document.getElementById("gasto-monto").value = monto;
  document.getElementById("gasto-descripcion").value = descripcion;
  document.getElementById("btn-guardar-gasto").textContent = "Actualizar Gasto";

  const btnCancelar = document.getElementById("btn-cancelar-gasto");
  if (btnCancelar) btnCancelar.classList.remove("oculto")
}

// Elimina un ingreso o gasto y refresca tablas y tarjetas KPI
async function eliminarMovimiento(tipo, id) {
  const token = sessionStorage.getItem("betania_token");
  if (!token) return;

  const confirmar = window.confirm("¿Confirma que desea eliminar este registro financiero?");
  if (!confirmar) return;

  const resp = await fetch(`${API_BASE_URL}/movimientos/${tipo}/${id}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
  });

  if (resp.ok) {
    // [NUEVO] Si se eliminaba el registro que estaba en edición, limpia el formulario
    if (tipo === "ingresos" && estadoIngresosGastos.editandoId === id) {
      cancelarEdicionIngreso();
    }
    if (tipo === "gastos" && estadoIngresosGastos.editandoId === id) {
      cancelarEdicionGasto()
    }

    await cargarModuloIngresosGastos();
    if (typeof cargarTarjetasResumen === "function") {
      await cargarTarjetasResumen();
    }
  } else {
    const err = await resp.json();
    alert(err.detail || "No se pudo eliminar el registro");
  }
}

// Enlaza los eventos del HTML inyectado (llamado una sola vez desde app.js)
function inicializarEventosIngresosGastos() {
  const formIngreso = document.getElementById("form-nuevo-ingreso");
  const formGasto = document.getElementById("form-nuevo-gasto");
  const btnFiltrar = document.getElementById("btn-filtrar-movimientos");
  // [NUEVO] Referencias a los botones de cancelar edición
  const btnCancelarIngreso = document.getElementById("btn-cancelar-ingreso");
  const btnCancelarGasto = document.getElementById("btn-cancelar-gasto");

  // Envío de formulario de Ingreso (POST si es nuevo, PUT si está en edición)
  if (formIngreso) {
    formIngreso.addEventListener("submit", async (e) => {
      e.preventDefault();
      const token = sessionStorage.getItem("betania_token");
      if (!token) return;

      const payload = {
        fecha: document.getElementById("ingreso-fecha").value,
        categoria: document.getElementById("ingreso-categoria").value,
        monto: parseFloat(document.getElementById("ingreso-monto").value),
        descripcion: document.getElementById("ingreso-descripcion").value.trim() || null,
      };

      const estaEditando =
        estadoIngresosGastos.editandoTipo === "ingreso" && estadoIngresosGastos.editandoId;
      const url = estaEditando
        ? `${API_BASE_URL}/movimientos/ingresos/${estadoIngresosGastos.editandoId}`
        : `${API_BASE_URL}/movimientos/ingresos`;
      const method = estaEditando ? "PUT" : "POST";

      const resp = await fetch(url, {
        method,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });

      if (resp.ok) {
        // [ACTUALIZADO] Sale del modo edición y limpia el formulario al guardar con éxito
        cancelarEdicionIngreso();
        await cargarModuloIngresosGastos();
        if (typeof cargarTarjetasResumen === "function") {
          await cargarTarjetasResumen();
        }
      } else {
        const err = await resp.json();
        alert(err.detail || "No se pudo guardar el ingreso");
      }
    });
  }

  // Envío de formulario de Gasto (POST si es nuevo, PUT si está en edición)
  if (formGasto) {
    formGasto.addEventListener("submit", async (e) => {
      e.preventDefault();
      const token = sessionStorage.getItem("betania_token");
      if (!token) return;

      const payload = {
        fecha: document.getElementById("gasto-fecha").value,
        clasificacion: document.getElementById("gasto-clasificacion").value,
        subcategoria: document.getElementById("gasto-subcategoria").value,
        monto: parseFloat(document.getElementById("gasto-monto").value),
        descripcion: document.getElementById("gasto-descripcion").value.trim() || null,
      };

      const estaEditando =
        estadoIngresosGastos.editandoTipo === "gasto" && estadoIngresosGastos.editandoId;
      const url = estaEditando
        ? `${API_BASE_URL}/movimientos/gastos/${estadoIngresosGastos.editandoId}`
        : `${API_BASE_URL}/movimientos/gastos`;
      const method = estaEditando ? "PUT" : "POST";

      const resp = await fetch(url, {
        method,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });

      if (resp.ok) {
        // [ACTUALIZADO] Sale del modo edición y limpia el formulario al guardar con éxito
        cancelarEdicionGasto();
        await cargarModuloIngresosGastos();
        if (typeof cargarTarjetasResumen === "function") {
          await cargarTarjetasResumen();
        }
      } else {
        const err = await resp.json();
        alert(err.detail || "No se pudo guardar el gasto");
      }
    });
  }

  // [NUEVO] Conecta los clics en los botones "Cancelar edición"
  if (btnCancelarIngreso) {
    btnCancelarIngreso.addEventListener("click", cancelarEdicionIngreso);
  }
  if (btnCancelarGasto) {
    btnCancelarGasto.addEventListener("click", cancelarEdicionGasto);
  }

  // Botón de filtro por fechas
  if (btnFiltrar) {
    btnFiltrar.addEventListener("click", cargarModuloIngresosGastos);
  }
}