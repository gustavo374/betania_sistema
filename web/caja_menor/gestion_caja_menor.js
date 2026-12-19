// ============================================================================
// MÓDULO INDEPENDIENTE: CAJA MENOR
// Se comunica con los endpoints /caja-menor/movimientos
// ============================================================================

const estadoCajaMenor = {
  puedeEditar: false,
};

function configurarPermisosCajaMenor(puedeEditar) {
  estadoCajaMenor.puedeEditar = Boolean(puedeEditar);
  const formCajaMenor = document.getElementById("form-movimiento-caja-menor");
  if (formCajaMenor) {
    formCajaMenor.classList.toggle("oculto", !estadoCajaMenor.puedeEditar);
  }
}

async function cargarModuloCajaMenor() {
  const token = sessionStorage.getItem("betania_token");
  if (!token) return;

  const fechaInicio = document.getElementById("cm-filtro-fecha-inicio")?.value || "";
  const fechaFin = document.getElementById("cm-filtro-fecha-fin")?.value || "";
  const tipo = document.getElementById("cm-filtro-tipo")?.value || "";

  const params = new URLSearchParams();
  if (fechaInicio) params.append("fecha_inicio", fechaInicio);
  if (fechaFin) params.append("fecha_fin", fechaFin);
  if (tipo) params.append("tipo", tipo);

  const query = params.toString() ? `?${params.toString()}` : "";

  try {
    const resp = await fetch(`${API_BASE_URL}/caja-menor/movimientos${query}`, {
      headers: { Authorization: `Bearer ${token}` },
    });

    if (!resp.ok) {
      throw new Error("No se pudieron cargar los movimientos de caja menor");
    }

    const datos = await resp.json();
    const saldoEl = document.getElementById("caja-menor-saldo-actual");
    if (saldoEl) {
      saldoEl.textContent = formateadorCOP.format(datos.saldo_actual);
    }

    renderizarTablaCajaMenor(datos.items);
  } catch (error) {
    console.error("Error cargando Caja Menor:", error);
  }
}

function renderizarTablaCajaMenor(items) {
  const tbody = document.getElementById("tbody-caja-menor");
  if (!tbody) return;

  if (!items.length) {
    tbody.innerHTML =
      '<tr><td colspan="6">Sin movimientos de caja menor en el filtro seleccionado.</td></tr>';
    return;
  }

  tbody.innerHTML = items
    .map((item) => {
      const etiquetaTipo =
        item.tipo === "INGRESO" ? "Ingreso (+)" : "Gasto (-)";
      return `
        <tr>
          <td>${item.fecha}</td>
          <td>${etiquetaTipo}</td>
          <td>${item.concepto}</td>
          <td>${item.observaciones || "-"}</td>
          <td><strong>${formateadorCOP.format(item.monto)}</strong></td>
          <td>${formateadorCOP.format(item.saldo_resultante)}</td>
        </tr>
      `;
    })
    .join("");
}

function inicializarEventosCajaMenor() {
  const formCajaMenor = document.getElementById("form-movimiento-caja-menor");
  const btnFiltrar = document.getElementById("btn-filtrar-caja-menor");
  const btnGuardar = document.getElementById("btn-guardar-caja-menor");

  if (formCajaMenor && !formCajaMenor.dataset.eventoRegistrado) {
    formCajaMenor.dataset.eventoRegistrado = "true";

    formCajaMenor.addEventListener("submit", async (e) => {
      e.preventDefault();

      const token = sessionStorage.getItem("betania_token");
      if (!token) {
        alert("Su sesión ha expirado. Inicie sesión nuevamente.");
        return;
      }

      const payload = {
        fecha: document.getElementById("cm-fecha").value,
        tipo: document.getElementById("cm-tipo").value,
        monto: parseFloat(document.getElementById("cm-monto").value),
        concepto: document.getElementById("cm-concepto").value.trim(),
        observaciones: document.getElementById("cm-observaciones").value.trim() || null,
      };

      if (btnGuardar) {
        btnGuardar.disabled = true;
        btnGuardar.textContent = "Guardando...";
      }

      try {
        const resp = await fetch(`${API_BASE_URL}/caja-menor/movimientos`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(payload),
        });

        const datos = await resp.json();
        if (!resp.ok) {
          alert(datos.detail || "No se pudo registrar el movimiento en caja menor");
          return;
        }

        formCajaMenor.reset();
        await cargarModuloCajaMenor();
        if (typeof cargarTarjetasResumen === "function") {
          await cargarTarjetasResumen();
        }
      } catch (error) {
        console.error("Error al registrar movimiento de caja menor:", error);
        alert("Error de conexión con el servidor al registrar el movimiento.");
      } finally {
        if (btnGuardar) {
          btnGuardar.disabled = false;
          btnGuardar.textContent = "Registrar Movimiento";
        }
      }
    });
  }

  if (btnFiltrar && !btnFiltrar.dataset.eventoRegistrado) {
    btnFiltrar.dataset.eventoRegistrado = "true";
    btnFiltrar.addEventListener("click", cargarModuloCajaMenor);
  }
}