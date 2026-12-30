// ============================================================================
// MÓDULO INDEPENDIENTE: REPORTES FINANCIEROS (EXCEL Y PDF)
// Consulta /reportes/consolidado y descarga archivos autenticados con JWT
// ============================================================================

// Construye el query string con el rango de fechas seleccionado (si existe)
function _obtenerQueryRangoReportes() {
  const fechaInicio = document.getElementById("rep-fecha-inicio")?.value || "";
  const fechaFin = document.getElementById("rep-fecha-fin")?.value || "";

  const params = new URLSearchParams();
  if (fechaInicio) params.append("fecha_inicio", fechaInicio);
  if (fechaFin) params.append("fecha_fin", fechaFin);

  const query = params.toString();
  return query ? `?${query}` : "";
}

// Consulta el consolidado financiero del período y actualiza tarjetas y tabla
async function cargarModuloReportes() {
  const token = sessionStorage.getItem("betania_token");
  if (!token) return;

  const query = _obtenerQueryRangoReportes();

  try {
    const resp = await fetch(`${API_BASE_URL}/reportes/consolidado${query}`, {
      headers: { Authorization: `Bearer ${token}` },
    });

    if (!resp.ok) {
      const err = await resp.json().catch(() => ({}));
      throw new Error(err.detail || "No se pudo cargar el consolidado del reporte");
    }

    const datos = await resp.json();
    const res = datos.resumen;

    // Actualiza las 3 tarjetas principales del módulo de reportes
    const elLiquidez = document.getElementById("rep-liquidez-total");
    const elCartera = document.getElementById("rep-posicion-cartera");
    const elFlujo = document.getElementById("rep-flujo-neto");

    if (elLiquidez) elLiquidez.textContent = formateadorCOP.format(res.liquidez_total);
    if (elCartera) elCartera.textContent = formateadorCOP.format(res.posicion_neta_cartera);
    if (elFlujo) elFlujo.textContent = formateadorCOP.format(res.flujo_neto_periodo);

    // Pinta la tabla de vista previa del consolidado
    const tbody = document.getElementById("tbody-reportes-consolidado");
    if (tbody) {
      const filas = [
        ["Saldo Caja Menor", res.saldo_caja_menor],
        ["Saldo Cuentas Bancarias", res.saldo_bancos],
        ["Inversiones Vigentes", res.inversiones_vigentes],
        ["Liquidez Total", res.liquidez_total],
        ["Cartera por Cobrar (Saldo Pendiente)", res.cartera_por_cobrar],
        ["Cartera por Pagar (Saldo Pendiente)", res.cartera_por_pagar],
        ["Posición Neta Cartera (CxC - CxP)", res.posicion_neta_cartera],
        ["Flujo Neto del Período", res.flujo_neto_periodo],
      ];

      tbody.innerHTML = filas
        .map(
          ([rubro, valor]) => `
          <tr>
            <td><strong>${rubro}</strong></td>
            <td>${formateadorCOP.format(valor)}</td>
          </tr>
        `
        )
        .join("");
    }
  } catch (error) {
    console.error("Error cargando Reportes Financieros:", error);
  }
}

// Descarga un archivo binario (Excel o PDF) enviando el JWT en Authorization
async function descargarReporteArchivo(formato) {
  const token = sessionStorage.getItem("betania_token");
  if (!token) {
    alert("Su sesión no está activa o expiró. Inicie sesión nuevamente.");
    return;
  }

  const ruta = formato === "excel" ? "/reportes/exportar/excel" : "/reportes/exportar/pdf";
  const query = _obtenerQueryRangoReportes();
  const btn =
    formato === "excel"
      ? document.getElementById("btn-exportar-excel")
      : document.getElementById("btn-exportar-pdf");

  if (btn) {
    btn.disabled = true;
    btn.textContent = "Generando...";
  }

  try {
    const resp = await fetch(`${API_BASE_URL}${ruta}${query}`, {
      headers: { Authorization: `Bearer ${token}` },
    });

    if (!resp.ok) {
      const err = await resp.json().catch(() => ({}));
      throw new Error(err.detail || "No se pudo generar el reporte");
    }

    // Extrae el nombre sugerido por el servidor si viene en Content-Disposition
    const disposition = resp.headers.get("Content-Disposition") || "";
    const match = disposition.match(/filename="([^"]+)"/);
    const nombreDefecto =
      formato === "excel"
        ? "reporte_financiero_betania.xlsx"
        : "reporte_financiero_betania.pdf";
    const nombreArchivo = match ? match[1] : nombreDefecto;

    const blob = await resp.blob();
    const url = window.URL.createObjectURL(blob);
    const enlace = document.createElement("a");
    enlace.href = url;
    enlace.download = nombreArchivo;
    document.body.appendChild(enlace);
    enlace.click();
    enlace.remove();
    window.URL.revokeObjectURL(url);
  } catch (error) {
    console.error(`Error exportando ${formato}:`, error);
    alert(error.message || "Error al descargar el reporte.");
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent =
        formato === "excel" ? "Descargar Excel (.xlsx)" : "Descargar PDF (.pdf)";
    }
  }
}

// Registra los eventos de consulta y descarga una sola vez al inyectar la vista
function inicializarEventosReportes() {
  const btnConsultar = document.getElementById("btn-consultar-reporte");
  const btnExcel = document.getElementById("btn-exportar-excel");
  const btnPdf = document.getElementById("btn-exportar-pdf");

  if (btnConsultar && !btnConsultar.dataset.eventoRegistrado) {
    btnConsultar.dataset.eventoRegistrado = "true";
    btnConsultar.addEventListener("click", cargarModuloReportes);
  }

  if (btnExcel && !btnExcel.dataset.eventoRegistrado) {
    btnExcel.dataset.eventoRegistrado = "true";
    btnExcel.addEventListener("click", () => descargarReporteArchivo("excel"));
  }

  if (btnPdf && !btnPdf.dataset.eventoRegistrado) {
    btnPdf.dataset.eventoRegistrado = "true";
    btnPdf.addEventListener("click", () => descargarReporteArchivo("pdf"));
  }
}