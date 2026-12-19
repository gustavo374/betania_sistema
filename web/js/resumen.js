// Formateador de moneda colombiana para mostrar cifras contables claras
const formateadorCOP = new Intl.NumberFormat("es-CO", {
  style: "currency",
  currency: "COP",
  maximumFractionDigits: 0,
});

// Consulta GET /resumen y actualiza las 4 tarjetas del panel principal
async function cargarTarjetasResumen() {
  const token = sessionStorage.getItem("betania_token");
  if (!token) return;

  try {
    const respuesta = await fetch(`${API_BASE_URL}/resumen`, {
      headers: { Authorization: `Bearer ${token}` },
    });

    if (!respuesta.ok) {
      throw new Error("No se pudo actualizar el resumen financiero");
    }

    const datos = await respuesta.json();

    // Actualiza el valor de cada una de las 4 tarjetas KPI
    document.getElementById("kpi-caja-menor").textContent = formateadorCOP.format(
      datos.caja_menor_disponible
    );
    document.getElementById("kpi-bancos").textContent = formateadorCOP.format(
      datos.saldo_bancos
    );
    document.getElementById("kpi-inversiones").textContent = formateadorCOP.format(
      datos.inversiones_vigentes
    );
    document.getElementById("kpi-resultado").textContent = formateadorCOP.format(
      datos.resultado_periodo
    );
  } catch (error) {
    console.error("Error al cargar tarjetas de resumen:", error);
  }
}