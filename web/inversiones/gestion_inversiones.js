// ============================================================================
// MÓDULO INDEPENDIENTE: INVERSIONES
// Gestiona consulta, registro, rentabilidad y estados ('VIGENTE', 'REDIMIDA', 'VENCIDA')
// ============================================================================

// Estado local del módulo para aplicar controles según el rol del usuario
const estadoInversiones = {
  puedeEditar: false,
};

// Muestra u oculta el formulario de registro según si el usuario es TESORERO
function configurarPermisosInversiones(puedeEditar) {
  estadoInversiones.puedeEditar = Boolean(puedeEditar);
  const formInv = document.getElementById("form-nueva-inversion");
  if (formInv) {
    formInv.classList.toggle("oculto", !estadoInversiones.puedeEditar);
  }
}

// Consulta GET /inversiones con filtros y actualiza el total vigente y la tabla
async function cargarModuloInversiones() {
  const token = sessionStorage.getItem("betania_token");
  if (!token) return;

  const estadoFiltro = document.getElementById("inv-filtro-estado")?.value || "";
  const buscarFiltro = document.getElementById("inv-filtro-buscar")?.value.trim() || "";

  // Construye los parámetros de consulta solo si fueron diligenciados
  const params = new URLSearchParams();
  if (estadoFiltro) params.append("estado", estadoFiltro);
  if (buscarFiltro) params.append("buscar", buscarFiltro);

  const query = params.toString() ? `?${params.toString()}` : "";

  try {
    const resp = await fetch(`${API_BASE_URL}/inversiones${query}`, {
      headers: { Authorization: `Bearer ${token}` },
    });

    if (!resp.ok) {
      throw new Error("No se pudieron cargar las inversiones");
    }

    const datos = await resp.json();

    // Actualiza el valor consolidado de inversiones VIGENTES en la cabecera del módulo
    const totalEl = document.getElementById("inversiones-total-vigente");
    if (totalEl) {
      totalEl.textContent = formateadorCOP.format(datos.total_vigente);
    }

    renderizarTablaInversiones(datos.items);
  } catch (error) {
    console.error("Error cargando Inversiones:", error);
  }
}

// Renderiza las filas de inversiones y habilita acciones de gestión solo para TESORERO
function renderizarTablaInversiones(items) {
  const tbody = document.getElementById("tbody-inversiones");
  if (!tbody) return;

  if (!items.length) {
    tbody.innerHTML =
      '<tr><td colspan="9">Sin inversiones registradas para el filtro seleccionado.</td></tr>';
    return;
  }

  tbody.innerHTML = items
    .map((item) => {
      let accionesHtml = "<span>Solo consulta</span>";

      // El TESORERO puede sumar rentabilidad o cambiar el estado a REDIMIDA o VENCIDA
      if (estadoInversiones.puedeEditar) {
        if (item.estado === "VIGENTE") {
          accionesHtml = `
            <button type="button" class="btn-secondary" onclick="registrarRentabilidadInversion(${item.id})">+ Rentabilidad</button>
            <button type="button" class="btn-secondary" onclick="cambiarEstadoInversion(${item.id}, 'REDIMIDA')">Redimir</button>
            <button type="button" class="btn-secondary" onclick="cambiarEstadoInversion(${item.id}, 'VENCIDA')">Marcar Vencida</button>
          `;
        } else if (item.estado === "VENCIDA") {
          accionesHtml = `
            <button type="button" class="btn-secondary" onclick="cambiarEstadoInversion(${item.id}, 'REDIMIDA')">Redimir</button>
          `;
        } else {
          accionesHtml = `<span>${item.estado}</span>`;
        }
      }

      const tasaTexto =
        item.tasa_porcentaje !== null && item.tasa_porcentaje !== undefined
          ? `${item.tasa_porcentaje}%`
          : "-";

      return `
        <tr>
          <td><strong>${item.entidad_o_instrumento}</strong></td>
          <td>${formateadorCOP.format(item.valor_invertido)}</td>
          <td>${formateadorCOP.format(item.rentabilidad_generada)}</td>
          <td><strong>${formateadorCOP.format(item.valor_total)}</strong></td>
          <td>${tasaTexto}</td>
          <td>${item.fecha_inicio}</td>
          <td>${item.fecha_vencimiento}</td>
          <td>${item.estado}</td>
          <td>${accionesHtml}</td>
        </tr>
      `;
    })
    .join("");
}

// Solicita un monto de rendimiento y lo suma mediante PATCH /inversiones/{id}
async function registrarRendimientoInversion(inversionId) {
  const token = sessionStorage.getItem("betania_token");
  if (!token) return;

  const valorTexto = prompt("Ingrese el monto de rentabilidad a sumar (COP):");
  if (valorTexto === null) return;

  const rendimientoAdicional = parseFloat(valorTexto);
  if (Number.isNaN(rendimientoAdicional) || rendimientoAdicional <= 0) {
    alert("Ingrese un monto válido mayor a cero.");
    return;
  }

  try {
    const resp = await fetch(`${API_BASE_URL}/inversiones/${inversionId}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ rentabilidad_adicional: rendimientoAdicional }),
    });

    const datos = await resp.json();
    if (!resp.ok) {
      alert(datos.detail || "No se pudo registrar la rentabilidad");
      return;
    }

    // Refresca la vista del módulo y las tarjetas KPI del tablero principal
    await cargarModuloInversiones();
    if (typeof cargarTarjetasResumen === "function") {
      await cargarTarjetasResumen();
    }
  } catch (error) {
    console.error("Error registrando rentabilidad:", error);
    alert("Error de conexión con el servidor al actualizar la inversión.");
  }
}

// Cambia el estado de la inversión a 'REDIMIDA' o 'VENCIDA' mediante PATCH /inversiones/{id}
async function cambiarEstadoInversion(inversionId, nuevoEstado) {
  const token = sessionStorage.getItem("betania_token");
  if (!token) return;

  if (!confirm(`¿Desea cambiar el estado de esta inversión a ${nuevoEstado}?`)) {
    return;
  }

  try {
    const resp = await fetch(`${API_BASE_URL}/inversiones/${inversionId}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ estado: nuevoEstado }),
    });

    const datos = await resp.json();
    if (!resp.ok) {
      alert(datos.detail || "No se pudo actualizar el estado de la inversión");
      return;
    }

    // Refresca el módulo y el resumen general para reflejar si sale o entra de VIGENTE
    await cargarModuloInversiones();
    if (typeof cargarTarjetasResumen === "function") {
      await cargarTarjetasResumen();
    }
  } catch (error) {
    console.error("Error actualizando estado de inversión:", error);
    alert("Error de conexión con el servidor al actualizar el estado.");
  }
}

// Registra los eventos del formulario y del botón de filtrado una sola vez
function inicializarEventosInversiones() {
  const formInv = document.getElementById("form-nueva-inversion");
  const btnFiltrar = document.getElementById("btn-filtrar-inversiones");
  const btnGuardar = document.getElementById("btn-guardar-inversion");

  if (formInv && !formInv.dataset.eventoRegistrado) {
    formInv.dataset.eventoRegistrado = "true";

    formInv.addEventListener("submit", async (e) => {
      e.preventDefault();

      const token = sessionStorage.getItem("betania_token");
      if (!token) {
        alert("Su sesión no está activa o expiró. Inicie sesión nuevamente.");
        return;
      }

      const tasaTexto = document.getElementById("inv-tasa").value;
      const payload = {
        entidad_o_instrumento: document.getElementById("inv-entidad-instrumento").value.trim(),
        valor_invertido: parseFloat(document.getElementById("inv-valor-invertido").value),
        rentabilidad_generada: parseFloat(document.getElementById("inv-rentabilidad").value || "0"),
        tasa_porcentaje: tasaTexto !== "" ? parseFloat(tasaTexto) : null,
        fecha_inicio: document.getElementById("inv-fecha-inicio").value,
        fecha_vencimiento: document.getElementById("inv-fecha-vencimiento").value,
        observaciones: document.getElementById("inv-observaciones").value.trim() || null,
      };

      if (btnGuardar) {
        btnGuardar.disabled = true;
        btnGuardar.textContent = "Guardando...";
      }

      try {
        const resp = await fetch(`${API_BASE_URL}/inversiones`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(payload),
        });

        const datos = await resp.json();
        if (!resp.ok) {
          alert(datos.detail || "No se pudo registrar la inversión");
          return;
        }

        formInv.reset();
        await cargarModuloInversiones();
        if (typeof cargarTarjetasResumen === "function") {
          await cargarTarjetasResumen();
        }
      } catch (error) {
        console.error("Error al registrar inversión:", error);
        alert("Error de conexión con el servidor al registrar la inversión.");
      } finally {
        if (btnGuardar) {
          btnGuardar.disabled = false;
          btnGuardar.textContent = "Registrar Inversión";
        }
      }
    });
  }

  if (btnFiltrar && !btnFiltrar.dataset.eventoRegistrado) {
    btnFiltrar.dataset.eventoRegistrado = "true";
    btnFiltrar.addEventListener("click", cargarModuloInversiones);
  }
}