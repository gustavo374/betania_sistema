// ============================================================================
// MÓDULO INDEPENDIENTE: CARTERA (CUENTAS POR COBRAR Y POR PAGAR)
// Gestiona consulta, creación y abonos alineados con los estados del esquema SQL
// ============================================================================

// Estado local del módulo para aplicar controles según permisos del rol
const estadoCartera = {
  puedeEditar: false,
};

// Muestra u oculta los formularios de creación según si el usuario es TESORERO
function configurarPermisosCartera(puedeEditar) {
  estadoCartera.puedeEditar = Boolean(puedeEditar);
  const formCxc = document.getElementById("form-nueva-cxc");
  const formCxp = document.getElementById("form-nueva-cxp");

  if (formCxc) formCxc.classList.toggle("oculto", !estadoCartera.puedeEditar);
  if (formCxp) formCxp.classList.toggle("oculto", !estadoCartera.puedeEditar);
}

// Consulta en paralelo cuentas por cobrar y por pagar aplicando filtros compartidos
async function cargarModuloCartera() {
  const token = sessionStorage.getItem("betania_token");
  if (!token) return;

  const estadoFiltro = document.getElementById("cart-filtro-estado")?.value || "";
  const buscarFiltro = document.getElementById("cart-filtro-buscar")?.value.trim() || "";

  // Construye parámetros independientes para CxC (estados PENDIENTE, PARCIAL, RECAUDADA)
  const paramsCxc = new URLSearchParams();
  if (estadoFiltro && ["PENDIENTE", "PARCIAL", "RECAUDADA"].includes(estadoFiltro)) {
    paramsCxc.append("estado", estadoFiltro);
  }
  if (buscarFiltro) paramsCxc.append("buscar", buscarFiltro);

  // Construye parámetros independientes para CxP (estados PENDIENTE, PARCIAL, PAGADA)
  const paramsCxp = new URLSearchParams();
  if (estadoFiltro && ["PENDIENTE", "PARCIAL", "PAGADA"].includes(estadoFiltro)) {
    paramsCxp.append("estado", estadoFiltro);
  }
  if (buscarFiltro) paramsCxp.append("buscar", buscarFiltro);

  const queryCxc = paramsCxc.toString() ? `?${paramsCxc.toString()}` : "";
  const queryCxp = paramsCxp.toString() ? `?${paramsCxp.toString()}` : "";

  try {
    const [respCxc, respCxp] = await Promise.all([
      fetch(`${API_BASE_URL}/cartera/por-cobrar${queryCxc}`, {
        headers: { Authorization: `Bearer ${token}` },
      }),
      fetch(`${API_BASE_URL}/cartera/por-pagar${queryCxp}`, {
        headers: { Authorization: `Bearer ${token}` },
      }),
    ]);

    if (!respCxc.ok || !respCxp.ok) {
      throw new Error("No se pudieron cargar las cuentas de cartera");
    }

    const datosCxc = await respCxc.json();
    const datosCxp = await respCxp.json();

    // Actualiza las tarjetas superiores de saldo pendiente por cobrar y por pagar
    const totalCobrarEl = document.getElementById("cartera-total-por-cobrar");
    const totalPagarEl = document.getElementById("cartera-total-por-pagar");

    if (totalCobrarEl) {
      totalCobrarEl.textContent = formateadorCOP.format(datosCxc.total_por_cobrar);
    }
    if (totalPagarEl) {
      totalPagarEl.textContent = formateadorCOP.format(datosCxp.total_por_pagar);
    }

    renderizarTablaCxc(datosCxc.items);
    renderizarTablaCxp(datosCxp.items);
  } catch (error) {
    console.error("Error cargando Cartera:", error);
  }
}

// Renderiza la tabla de cuentas por cobrar y habilita abonos si es TESORERO
function renderizarTablaCxc(items) {
  const tbody = document.getElementById("tbody-cxc");
  if (!tbody) return;

  if (!items.length) {
    tbody.innerHTML =
      '<tr><td colspan="8">Sin cuentas por cobrar para los filtros seleccionados.</td></tr>';
    return;
  }

  tbody.innerHTML = items
    .map((item) => {
      let accionesHtml = "<span>Solo consulta</span>";
      if (estadoCartera.puedeEditar) {
        accionesHtml =
          item.estado !== "RECAUDADA"
            ? `<button type="button" class="btn-secondary" onclick="registrarAbonoCxc(${item.id}, ${item.saldo_pendiente})">Abonar</button>`
            : "<span>RECAUDADA</span>";
      }

      return `
        <tr>
          <td><strong>${item.deudor}</strong></td>
          <td>${item.concepto}</td>
          <td>${item.fecha_emision}</td>
          <td>${item.fecha_vencimiento}</td>
          <td>${formateadorCOP.format(item.monto_total)}</td>
          <td><strong>${formateadorCOP.format(item.saldo_pendiente)}</strong></td>
          <td>${item.estado}</td>
          <td>${accionesHtml}</td>
        </tr>
      `;
    })
    .join("");
}

// Renderiza la tabla de cuentas por pagar y habilita abonos si es TESORERO
function renderizarTablaCxp(items) {
  const tbody = document.getElementById("tbody-cxp");
  if (!tbody) return;

  if (!items.length) {
    tbody.innerHTML =
      '<tr><td colspan="8">Sin cuentas por pagar para los filtros seleccionados.</td></tr>';
    return;
  }

  tbody.innerHTML = items
    .map((item) => {
      let accionesHtml = "<span>Solo consulta</span>";
      if (estadoCartera.puedeEditar) {
        accionesHtml =
          item.estado !== "PAGADA"
            ? `<button type="button" class="btn-secondary" onclick="registrarAbonoCxp(${item.id}, ${item.saldo_pendiente})">Abonar</button>`
            : "<span>PAGADA</span>";
      }

      return `
        <tr>
          <td><strong>${item.acreedor_o_tercero}</strong></td>
          <td>${item.concepto}</td>
          <td>${item.fecha_emision}</td>
          <td>${item.fecha_vencimiento}</td>
          <td>${formateadorCOP.format(item.monto_total)}</td>
          <td><strong>${formateadorCOP.format(item.saldo_pendiente)}</strong></td>
          <td>${item.estado}</td>
          <td>${accionesHtml}</td>
        </tr>
      `;
    })
    .join("");
}

// Solicita el monto del abono a una cuenta por cobrar y envía PATCH /cartera/por-cobrar/{id}/abono
async function registrarAbonoCxc(cuentaId, saldoPendiente) {
  const token = sessionStorage.getItem("betania_token");
  if (!token) return;

  const entrada = prompt(
    `Saldo pendiente: ${formateadorCOP.format(saldoPendiente)}. Ingrese el valor del abono (COP):`
  );
  if (entrada === null) return;

  const montoAbono = parseFloat(entrada);
  if (Number.isNaN(montoAbono) || montoAbono <= 0 || montoAbono > saldoPendiente) {
    alert("Ingrese un monto válido mayor a 0 y menor o igual al saldo pendiente.");
    return;
  }

  try {
    const resp = await fetch(`${API_BASE_URL}/cartera/por-cobrar/${cuentaId}/abono`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ monto_abono: montoAbono }),
    });

    const datos = await resp.json();
    if (!resp.ok) {
      alert(datos.detail || "No se pudo aplicar el abono a la cuenta por cobrar");
      return;
    }

    await cargarModuloCartera();
    if (typeof cargarTarjetasResumen === "function") {
      await cargarTarjetasResumen();
    }
  } catch (error) {
    console.error("Error abonando cuenta por cobrar:", error);
    alert("Error de conexión con el servidor al registrar el abono.");
  }
}

// Solicita el monto del abono a una cuenta por pagar y envía PATCH /cartera/por-pagar/{id}/abono
async function registrarAbonoCxp(cuentaId, saldoPendiente) {
  const token = sessionStorage.getItem("betania_token");
  if (!token) return;

  const entrada = prompt(
    `Saldo pendiente: ${formateadorCOP.format(saldoPendiente)}. Ingrese el valor del abono (COP):`
  );
  if (entrada === null) return;

  const montoAbono = parseFloat(entrada);
  if (Number.isNaN(montoAbono) || montoAbono <= 0 || montoAbono > saldoPendiente) {
    alert("Ingrese un monto válido mayor a 0 y menor o igual al saldo pendiente.");
    return;
  }

  try {
    const resp = await fetch(`${API_BASE_URL}/cartera/por-pagar/${cuentaId}/abono`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ monto_abono: montoAbono }),
    });

    const datos = await resp.json();
    if (!resp.ok) {
      alert(datos.detail || "No se pudo aplicar el abono a la cuenta por pagar");
      return;
    }

    await cargarModuloCartera();
    if (typeof cargarTarjetasResumen === "function") {
      await cargarTarjetasResumen();
    }
  } catch (error) {
    console.error("Error abonando cuenta por pagar:", error);
    alert("Error de conexión con el servidor al registrar el abono.");
  }
}

// Registra los eventos de ambos formularios y del botón de filtrado una sola vez
function inicializarEventosCartera() {
  const formCxc = document.getElementById("form-nueva-cxc");
  const formCxp = document.getElementById("form-nueva-cxp");
  const btnFiltrar = document.getElementById("btn-filtrar-cartera");

  if (formCxc && !formCxc.dataset.eventoRegistrado) {
    formCxc.dataset.eventoRegistrado = "true";
    formCxc.addEventListener("submit", async (e) => {
      e.preventDefault();
      const token = sessionStorage.getItem("betania_token");
      if (!token) {
        alert("Su sesión no está activa o expiró. Inicie sesión nuevamente.");
        return;
      }

      const fechaEmision = document.getElementById("cxc-fecha-emision").value;
      const payload = {
        deudor: document.getElementById("cxc-deudor").value.trim(),
        concepto: document.getElementById("cxc-concepto").value.trim(),
        monto_total: parseFloat(document.getElementById("cxc-monto-total").value),
        fecha_emision: fechaEmision || null,
        fecha_vencimiento: document.getElementById("cxc-fecha-vencimiento").value,
      };

      const btnGuardar = document.getElementById("btn-guardar-cxc");
      if (btnGuardar) {
        btnGuardar.disabled = true;
        btnGuardar.textContent = "Guardando...";
      }

      try {
        const resp = await fetch(`${API_BASE_URL}/cartera/por-cobrar`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(payload),
        });

        const datos = await resp.json();
        if (!resp.ok) {
          alert(datos.detail || "No se pudo registrar la cuenta por cobrar");
          return;
        }

        formCxc.reset();
        await cargarModuloCartera();
        if (typeof cargarTarjetasResumen === "function") {
          await cargarTarjetasResumen();
        }
      } catch (error) {
        console.error("Error al crear cuenta por cobrar:", error);
        alert("Error de conexión con el servidor al registrar la cuenta por cobrar.");
      } finally {
        if (btnGuardar) {
          btnGuardar.disabled = false;
          btnGuardar.textContent = "Registrar Cuenta por Cobrar";
        }
      }
    });
  }

  if (formCxp && !formCxp.dataset.eventoRegistrado) {
    formCxp.dataset.eventoRegistrado = "true";
    formCxp.addEventListener("submit", async (e) => {
      e.preventDefault();
      const token = sessionStorage.getItem("betania_token");
      if (!token) {
        alert("Su sesión no está activa o expiró. Inicie sesión nuevamente.");
        return;
      }

      const fechaEmision = document.getElementById("cxp-fecha-emision").value;
      const payload = {
        acreedor_o_tercero: document.getElementById("cxp-acreedor").value.trim(),
        concepto: document.getElementById("cxp-concepto").value.trim(),
        monto_total: parseFloat(document.getElementById("cxp-monto-total").value),
        fecha_emision: fechaEmision || null,
        fecha_vencimiento: document.getElementById("cxp-fecha-vencimiento").value,
      };

      const btnGuardar = document.getElementById("btn-guardar-cxp");
      if (btnGuardar) {
        btnGuardar.disabled = true;
        btnGuardar.textContent = "Guardando...";
      }

      try {
        const resp = await fetch(`${API_BASE_URL}/cartera/por-pagar`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(payload),
        });

        const datos = await resp.json();
        if (!resp.ok) {
          alert(datos.detail || "No se pudo registrar la cuenta por pagar");
          return;
        }

        formCxp.reset();
        await cargarModuloCartera();
        if (typeof cargarTarjetasResumen === "function") {
          await cargarTarjetasResumen();
        }
      } catch (error) {
        console.error("Error al crear cuenta por pagar:", error);
        alert("Error de conexión con el servidor al registrar la cuenta por pagar.");
      } finally {
        if (btnGuardar) {
          btnGuardar.disabled = false;
          btnGuardar.textContent = "Registrar Cuenta por Pagar";
        }
      }
    });
  }

  if (btnFiltrar && !btnFiltrar.dataset.eventoRegistrado) {
    btnFiltrar.dataset.eventoRegistrado = "true";
    btnFiltrar.addEventListener("click", cargarModuloCartera);
  }
}