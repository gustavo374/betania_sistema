// ============================================================================
// MÓDULO INDEPENDIENTE: CUENTAS BANCARIAS Y CONCILIACIÓN
// Gestiona cuentas, movimientos y conciliación contra /cuentas-bancarias
// ============================================================================

// Etiquetas amigables para los tipos de movimiento bancario
const ETIQUETAS_TIPO_MOV_BANCO = {
  CREDITO: "Crédito (+)",
  DEBITO: "Débito (-)",
};

// Estado local del módulo para recordar permisos de escritura
const estadoCuentasBancarias = {
  puedeEditar: false,
};

// Muestra u oculta los formularios de creación de cuenta y movimiento según el rol
function configurarPermisosCuentasBancarias(puedeEditar) {
  estadoCuentasBancarias.puedeEditar = Boolean(puedeEditar);

  const formCuenta = document.getElementById("form-nueva-cuenta-bancaria");
  const formMov = document.getElementById("form-movimiento-bancario");

  if (formCuenta) formCuenta.classList.toggle("oculto", !estadoCuentasBancarias.puedeEditar);
  if (formMov) formMov.classList.toggle("oculto", !estadoCuentasBancarias.puedeEditar);
}

// Consulta en paralelo cuentas y movimientos bancarios aplicando filtros activos
async function cargarModuloCuentasBancarias() {
  const token = sessionStorage.getItem("betania_token");
  if (!token) return;

  const cuentaFiltro = document.getElementById("cb-filtro-cuenta")?.value || "";
  const fechaInicio = document.getElementById("cb-filtro-fecha-inicio")?.value || "";
  const fechaFin = document.getElementById("cb-filtro-fecha-fin")?.value || "";
  const conciliadoFiltro = document.getElementById("cb-filtro-conciliado")?.value || "";

  const params = new URLSearchParams();
  if (cuentaFiltro) params.append("cuenta_id", cuentaFiltro);
  if (fechaInicio) params.append("fecha_inicio", fechaInicio);
  if (fechaFin) params.append("fecha_fin", fechaFin);
  if (conciliadoFiltro !== "") params.append("conciliado", conciliadoFiltro);

  const queryMov = params.toString() ? `?${params.toString()}` : "";

  try {
    const [respCuentas, respMov] = await Promise.all([
      fetch(`${API_BASE_URL}/cuentas-bancarias`, {
        headers: { Authorization: `Bearer ${token}` },
      }),
      fetch(`${API_BASE_URL}/cuentas-bancarias/movimientos${queryMov}`, {
        headers: { Authorization: `Bearer ${token}` },
      }),
    ]);

    if (!respCuentas.ok || !respMov.ok) {
      throw new Error("No se pudieron cargar las cuentas y movimientos bancarios");
    }

    const dataCuentas = await respCuentas.json();
    const dataMov = await respMov.json();

    // Actualiza el saldo consolidado de bancos en la cabecera del módulo
    const saldoTotalEl = document.getElementById("bancos-saldo-total");
    if (saldoTotalEl) {
      saldoTotalEl.textContent = formateadorCOP.format(dataCuentas.saldo_total);
    }

    renderizarCuentasRegistradas(dataCuentas.cuentas, cuentaFiltro);
    renderizarMovimientosBancarios(dataMov.items);
  } catch (error) {
    console.error("Error cargando Cuentas Bancarias:", error);
  }
}

// Pinta las tarjetas por cuenta y sincroniza los selectores de filtro y formulario
function renderizarCuentasRegistradas(cuentas, cuentaSeleccionadaFiltro) {
  const listaEl = document.getElementById("cb-lista-cuentas");
  const selectFiltro = document.getElementById("cb-filtro-cuenta");
  const selectForm = document.getElementById("cb-mov-cuenta");

  if (listaEl) {
    if (!cuentas.length) {
      listaEl.innerHTML =
        '<article class="kpi-card"><span class="kpi-label">Sin cuentas</span><strong class="kpi-value">$ 0</strong><small class="kpi-hint">Registre una cuenta bancaria</small></article>';
    } else {
      listaEl.innerHTML = cuentas
        .map(
          (c) => `
          <article class="kpi-card">
            <span class="kpi-label">${c.banco} (${c.tipo_cuenta === "AHORROS" ? "Ahorros" : "Corriente"})</span>
            <strong class="kpi-value">${formateadorCOP.format(c.saldo_actual)}</strong>
            <small class="kpi-hint">Cuenta: ${c.numero_cuenta}</small>
          </article>
        `
        )
        .join("");
    }
  }

  if (selectFiltro) {
    selectFiltro.innerHTML =
      '<option value="">Todas las cuentas</option>' +
      cuentas
        .map(
          (c) =>
            `<option value="${c.id}" ${String(c.id) === String(cuentaSeleccionadaFiltro) ? "selected" : ""}>${c.banco} - ${c.numero_cuenta}</option>`
        )
        .join("");
  }

  if (selectForm) {
    selectForm.innerHTML = cuentas
      .map(
        (c) =>
          `<option value="${c.id}">${c.banco} (${c.numero_cuenta}) - ${formateadorCOP.format(c.saldo_actual)}</option>`
      )
      .join("");
  }
}

// Dibuja la tabla de movimientos bancarios y permite alternar conciliación si es TESORERO
function renderizarMovimientosBancarios(items) {
  const tbody = document.getElementById("tbody-movimientos-bancarios");
  if (!tbody) return;

  if (!items.length) {
    tbody.innerHTML =
      '<tr><td colspan="7">Sin movimientos bancarios para los filtros seleccionados.</td></tr>';
    return;
  }

  tbody.innerHTML = items
    .map((item) => {
      const estadoTexto = item.conciliado ? "Conciliado" : "Pendiente";
      const celdaConciliacion = estadoCuentasBancarias.puedeEditar
        ? `<label>
             <input type="checkbox" ${item.conciliado ? "checked" : ""} onchange="alternarConciliacion(${item.id}, this.checked)" />
             ${estadoTexto}
           </label>`
        : `<span>${estadoTexto}</span>`;

      return `
        <tr>
          <td>${item.fecha}</td>
          <td>${item.banco} (${item.numero_cuenta})</td>
          <td>${ETIQUETAS_TIPO_MOV_BANCO[item.tipo] || item.tipo}</td>
          <td>${item.referencia || "-"}</td>
          <td>${item.descripcion}</td>
          <td><strong>${formateadorCOP.format(item.monto)}</strong></td>
          <td>${formateadorCOP.format(item.saldo_resultante)}</td>
          <td>${celdaConciliacion}</td>
        </tr>
      `;
    })
    .join("");
}

// Actualiza en el backend si un movimiento quedó conciliado con el extracto bancario
async function alternarConciliacion(movimientoId, conciliado) {
  const token = sessionStorage.getItem("betania_token");
  if (!token) return;

  try {
    const resp = await fetch(
      `${API_BASE_URL}/cuentas-bancarias/movimientos/${movimientoId}/conciliacion`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ conciliado }),
      }
    );

    if (!resp.ok) {
      const err = await resp.json();
      alert(err.detail || "No se pudo actualizar el estado de conciliación");
      await cargarModuloCuentasBancarias();
    }
  } catch (error) {
    console.error("Error actualizando conciliación:", error);
  }
}

// Registra los listeners de formularios y filtros una sola vez al cargar la vista
function inicializarEventosCuentasBancarias() {
  const formCuenta = document.getElementById("form-nueva-cuenta-bancaria");
  const formMov = document.getElementById("form-movimiento-bancario");
  const btnFiltrar = document.getElementById("btn-filtrar-bancos");

  if (formCuenta && !formCuenta.dataset.eventoRegistrado) {
    formCuenta.dataset.eventoRegistrado = "true";
    formCuenta.addEventListener("submit", async (e) => {
      e.preventDefault();
      const token = sessionStorage.getItem("betania_token");
      if (!token) return;

      const payload = {
        banco: document.getElementById("cb-banco").value.trim(),
        tipo_cuenta: document.getElementById("cb-tipo-cuenta").value,
        numero_cuenta: document.getElementById("cb-numero-cuenta").value.trim(),
        saldo_inicial: parseFloat(document.getElementById("cb-saldo-inicial").value),
      };

    try {
      const resp = await fetch(`${API_BASE_URL}/cuentas-bancarias`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });

      const datos = await resp.json();
      if (!resp.ok) {
        alert(datos.detail || "No se pudo crear la cuenta bancaria");
        return;
      }

      formCuenta.reset();
      await cargarModuloCuentasBancarias();
      if (typeof cargarTarjetasResumen === "function") {
        await cargarTarjetasResumen();
      }
    } catch (error) {
        console.error("Error al crear cuenta bancaria", error);
        alert("Error de conexion con el servidor al guardar la cuenta.");
    } finally {
        if (btnGuardarCuenta) {
            btnGuardarCuenta.disabled = false;
            btnGuardarCuenta.textContent = "Guardar Cuenta";
        }
    }
   });
  }

  if (formMov && !formMov.dataset.eventoRegistrado) {
    formMov.dataset.eventoRegistrado = "true";
    formMov.addEventListener("submit", async (e) => {
      e.preventDefault();
      const token = sessionStorage.getItem("betania_token");
      if (!token) return;

      const payload = {
        cuenta_id: parseInt(document.getElementById("cb-mov-cuenta").value, 10),
        fecha: document.getElementById("cb-mov-fecha").value,
        tipo: document.getElementById("cb-mov-tipo").value,
        monto: parseFloat(document.getElementById("cb-mov-monto").value),
        referencia: document.getElementById("cb-mov-referencia").value.trim() || null,
        descripcion: document.getElementById("cb-mov-descripcion").value.trim(),
        conciliado: Boolean(document.getElementById("cb-mov-conciliado").checked),
      };

      const resp = await fetch(`${API_BASE_URL}/cuentas-bancarias/movimientos`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });

      const datos = await resp.json();
      if (!resp.ok) {
        alert(datos.detail || "No se pudo registrar el movimiento bancario");
        return;
      }

      formMov.reset();
      await cargarModuloCuentasBancarias();
      if (typeof cargarTarjetasResumen === "function") {
        await cargarTarjetasResumen();
      }
    });
  }

  if (btnFiltrar && !btnFiltrar.dataset.eventoRegistrado) {
    btnFiltrar.dataset.eventoRegistrado = "true";
    btnFiltrar.addEventListener("click", cargarModuloCuentasBancarias);
  }
}