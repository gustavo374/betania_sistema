// Dirección base donde corre el servidor FastAPI en desarrollo local
const API_BASE_URL = "http://127.0.0.1:8000";

// Referencias a los elementos principales del DOM
const vistaLogin = document.getElementById("vista-login");
const vistaPanel = document.getElementById("vista-panel");
const formLogin = document.getElementById("form-login");
const mensajeErrorLogin = document.getElementById("mensaje-error-login");
const btnIngresar = document.getElementById("btn-ingresar");
const btnCerrarSesion = document.getElementById("btn-cerrar-sesion");

// Elementos dinámicos del panel principal
const badgeRol = document.getElementById("badge-rol");
const subtituloUsuario = document.getElementById("subtitulo-usuario");
const bannerPermisos = document.getElementById("banner-permisos");
const accionesTesorero = document.getElementById("acciones-tesorero");
const tituloModulo = document.getElementById("titulo-modulo");
const tituloDetalleModulo = document.getElementById("titulo-detalle-modulo");
const descripcionModulo = document.getElementById("descripcion-modulo");

// Contenedores donde se inyectan las vistas HTML independientes de cada módulo
const contenedorIngresosGastos = document.getElementById("contenedor-ingresos-gastos");
const contenedorCajaMenor = document.getElementById("contenedor-caja-menor");
const contenedorCuentasBancarias = document.getElementById("contenedor-cuentas-bancarias");
const contenedorInversiones = document.getElementById("contenedor-inversiones");
const contenedorCartera = document.getElementById("contenedor-cartera");
const contenedorReportes = document.getElementById("contenedor-reportes");
// [NUEVO] contenedor para el modulo de usuarios para restablecer contraseñas
const contenedorAdminUsuarios = document.getElementById("contenedor-admin-usuarios");


// Variables de estado global para conservar el usuario y evitar recargar vistas ya inyectadas
let usuarioActual = null;
let vistaIngresosGastosCargada = false;
let vistaCajaMenorCargada = false;
let vistaCuentasBancariasCargada = false;
let vistaInversionesCargada = false;
let vistaCarteraCargada = false;
let vistaReportesCargada = false;
let vistaAdminUsuariosCargada = false;

// Textos orientativos en lenguaje sencillo para cada módulo del sistema
const INFO_MODULOS = {
  resumen: {
    titulo: "Resumen General",
    detalle:
      "Vista consolidada de caja menor, saldos bancarios, inversiones vigentes y resultado del período."
  },
  "caja-menor": {
    titulo: "Caja Menor",
    detalle:
      "Control del saldo disponible e historial de ingresos y gastos menores."
  },
  bancos: {
    titulo: "Cuentas Bancarias",
    detalle:
      "Consulta de saldos bancarios, movimientos y proceso de conciliación."
  },
  inversiones: {
    titulo: "Inversiones",
    detalle:
      "Seguimiento del valor invertido, rentabilidad generada, fechas de vencimiento y estado."
  },
  cartera: {
    titulo: "Cuentas por Cobrar y por Pagar",
    detalle:
      "Control de obligaciones a favor de la iglesia y compromisos pendientes con terceros."
  },
  "ingresos-gastos": {
    titulo: "Ingresos y Gastos",
    detalle:
      "Clasificación de diezmos, ofrendas, donaciones, actividades especiales, gastos fijos y gastos variables."
  },
  reportes: {
    titulo: "Reportes Financieros (Excel y PDF)",
    detalle:
      "Generación de estados financieros, flujo de caja y consolidados mensuales y anuales listos para exportar."
  }
};

// [NUEVO] Sincroniza menú lateral, cabecera y visibilidad del contenedor del módulo solicitado
function activarModuloEnUI(clave) {
  document.querySelectorAll(".nav-item").forEach((b) => {
    b.classList.toggle("active", b.dataset.modulo === clave);
  });

  const info = INFO_MODULOS[clave];
  if (info) {
    tituloModulo.textContent = info.titulo;
    tituloDetalleModulo.textContent = info.titulo;
    descripcionModulo.textContent = info.detalle;
  }

  if (contenedorIngresosGastos) {
    contenedorIngresosGastos.classList.toggle("oculto", clave !== "ingresos-gastos");
  }
  if (contenedorCajaMenor) {
    contenedorCajaMenor.classList.toggle("oculto", clave !== "caja-menor");
  }
  if (contenedorCuentasBancarias) {
    contenedorCuentasBancarias.classList.toggle("oculto", clave !== "bancos");
  }
  if (contenedorInversiones) {
    contenedorInversiones.classList.toggle("oculto", clave !== "inversiones");
  }
  if (contenedorCartera) {
    contenedorCartera.classList.toggle("oculto", clave !== "cartera");
  }
  if (contenedorReportes) {
    contenedorReportes.classList.toggle("oculto", clave !== "reportes");
  }
  if (contenedorAdminUsuarios){
    contenedorAdminUsuarios.classList.toggle("oculto", clave !== "usuarios");
  }
}

// Maneja el envío del formulario de inicio de sesión
formLogin.addEventListener("submit", async (evento) => {
  evento.preventDefault();
  mensajeErrorLogin.classList.add("oculto");
  btnIngresar.disabled = true;
  btnIngresar.textContent = "Verificando...";

  const usuario = document.getElementById("usuario").value.trim();
  const password = document.getElementById("password").value;

  const cuerpoFormulario = new URLSearchParams();
  cuerpoFormulario.append("username", usuario);
  cuerpoFormulario.append("password", password);

  try {
    const respuesta = await fetch(`${API_BASE_URL}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: cuerpoFormulario
    });

    const datos = await respuesta.json();

    if (!respuesta.ok) {
      throw new Error(datos.detail || "No se pudo iniciar sesión");
    }

    sessionStorage.setItem("betania_token", datos.access_token);
    await mostrarPanelUsuario(datos.usuario);
    formLogin.reset();
  } catch (error) {
    mensajeErrorLogin.textContent = error.message;
    mensajeErrorLogin.classList.remove("oculto");
  } finally {
    btnIngresar.disabled = false;
    btnIngresar.textContent = "Ingresar al sistema";
  }
});

// Alterna de la pantalla de login al panel, aplica permisos por rol y refresca módulos cargados
async function mostrarPanelUsuario(usuario) {
  usuarioActual = usuario;

  vistaLogin.classList.add("oculto");
  vistaPanel.classList.remove("oculto");

  badgeRol.textContent = usuario.rol;
  subtituloUsuario.textContent = `Sesión activa: ${usuario.nombre_completo} (${usuario.usuario})`;

  // [NUEVO] Oculta o muestra el boton del menu de usuarios segun el rol
  const navUsuarios = document.querySelector('.nav-item[data-modulo="usuarios"]');
  if (navUsuarios) {
    navUsuarios.classList.toggle("oculto", !Boolean(usuario.puede_editar));
  }

  if (usuario.puede_editar) {
    bannerPermisos.textContent = "Modo Administración (Tesorero)";
    bannerPermisos.classList.add("editor");
    accionesTesorero.classList.remove("oculto");
  } else {
    bannerPermisos.textContent = "Modo Solo Consulta";
    bannerPermisos.classList.remove("editor");
    accionesTesorero.classList.add("oculto");
  }

  if (typeof cargarTarjetasResumen === "function") {
    await cargarTarjetasResumen();
  }

  if (vistaIngresosGastosCargada && typeof configurarPermisosIngresosGastos === "function") {
    configurarPermisosIngresosGastos(Boolean(usuario.puede_editar));
  }
  if (vistaCajaMenorCargada && typeof configurarPermisosCajaMenor === "function") {
    configurarPermisosCajaMenor(Boolean(usuario.puede_editar));
  }
  if (vistaCuentasBancariasCargada && typeof configurarPermisosCuentasBancarias === "function") {
    configurarPermisosCuentasBancarias(Boolean(usuario.puede_editar));
  }
  if (vistaInversionesCargada && typeof configurarPermisosInversiones === "function") {
    configurarPermisosInversiones(Boolean(usuario.puede_editar));
  }
  if (vistaCarteraCargada && typeof configurarPermisosCartera === "function") {
    configurarPermisosCartera(Boolean(usuario.puede_editar));
  }
  // [NUEVO] Sincroniza permisos y recarga el combo de usuarios si el módulo ya estaba cargado
  if (vistaAdminUsuariosCargada && typeof configurarPermisosAdminUsuarios === "function") {
    configurarPermisosAdminUsuarios(Boolean(usuario.puede_editar));
    if (usuario.puede_editar && typeof cargarUsuariosParaAdmin === "function") {
      await cargarUsuariosParaAdmin();
    }
  }
}

// Cambia de módulo en el menú lateral y carga bajo demanda el módulo seleccionado
document.querySelectorAll(".nav-item").forEach((boton) => {
  boton.addEventListener("click", async () => {
    const clave = boton.dataset.modulo;

    // [NUEVO] Evita que roles de solo consulta entren a administración de usuarios por DOM
    if (clave === "usuarios" && !usuarioActual?.puede_editar) {
      return;
    }

    activarModuloEnUI(clave);

    if (clave === "ingresos-gastos") {
      await abrirModuloIngresosGastos();
    } else if (clave === "caja-menor") {
      await abrirModuloCajaMenor();
    } else if (clave === "bancos") {
      await abrirModuloCuentasBancarias();
    } else if (clave === "inversiones") {
      await abrirModuloInversiones();
    } else if (clave === "cartera") {
      await abrirModuloCartera();
    } else if (clave === "reportes") {
      await abrirModuloReportes();
    } else if (clave === "usuarios") {
      await abrirModuloAdminUsuarios();
    }
  });
});

// [NUEVO] Conecta los botones de Acciones rápidas de tesorería en Resumen General
document.querySelectorAll("#acciones-tesorero [data-accion]").forEach((boton) => {
  boton.addEventListener("click", async () => {
    if (!usuarioActual?.puede_editar) return;

    const accion = boton.dataset.accion;

    if (accion === "ingreso" || accion === "gasto") {
      activarModuloEnUI("ingresos-gastos");
      await abrirModuloIngresosGastos();

      // Preselecciona el tipo en el formulario de Ingresos y Gastos si el selector existe
      const selectTipo =
        document.getElementById("ig-tipo") ||
        document.querySelector("#contenedor-ingresos-gastos select[name='tipo']");
      if (selectTipo) {
        selectTipo.value = accion === "ingreso" ? "INGRESO" : "GASTO";
        selectTipo.dispatchEvent(new Event("change", { bubbles: true }));
      }

      const formIg =
        document.getElementById("form-ingreso-gasto") ||
        document.querySelector("#contenedor-ingresos-gastos form");
      formIg?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }

    if (accion === "banco") {
      activarModuloEnUI("bancos");
      await abrirModuloCuentasBancarias();

      const formMov = document.getElementById("form-movimiento-bancario");
      formMov?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  });
});

// Función modular para cargar ingresos_gastos/vista_ingresos_gastos.html una sola vez
async function abrirModuloIngresosGastos() {
  if (!contenedorIngresosGastos) return;

  try {
    if (!vistaIngresosGastosCargada) {
      const respuesta = await fetch("ingresos_gastos/vista_ingresos_gastos.html");
      if (!respuesta.ok) {
        throw new Error("No se pudo cargar la vista de Ingresos y Gastos");
      }

      contenedorIngresosGastos.innerHTML = await respuesta.text();
      vistaIngresosGastosCargada = true;

      if (typeof inicializarEventosIngresosGastos === "function") {
        inicializarEventosIngresosGastos();
      }
    }

    if (typeof configurarPermisosIngresosGastos === "function") {
      configurarPermisosIngresosGastos(Boolean(usuarioActual?.puede_editar));
    }

    if (typeof cargarModuloIngresosGastos === "function") {
      await cargarModuloIngresosGastos();
    }
  } catch (error) {
    console.error("Error al abrir el módulo de Ingresos y Gastos:", error);
  }
}

// Función modular para cargar caja_menor/vista_caja_menor.html una sola vez
async function abrirModuloCajaMenor() {
  if (!contenedorCajaMenor) return;

  try {
    if (!vistaCajaMenorCargada) {
      const respuesta = await fetch("caja_menor/vista_caja_menor.html");
      if (!respuesta.ok) {
        throw new Error("No se pudo cargar la vista de Caja Menor");
      }

      contenedorCajaMenor.innerHTML = await respuesta.text();
      vistaCajaMenorCargada = true;

      if (typeof inicializarEventosCajaMenor === "function") {
        inicializarEventosCajaMenor();
      }
    }

    if (typeof configurarPermisosCajaMenor === "function") {
      configurarPermisosCajaMenor(Boolean(usuarioActual?.puede_editar));
    }

    if (typeof cargarModuloCajaMenor === "function") {
      await cargarModuloCajaMenor();
    }
  } catch (error) {
    console.error("Error al abrir el módulo de Caja Menor:", error);
  }
}

// Función modular para cargar cuentas_bancarias/vista_cuentas_bancarias.html una sola vez
async function abrirModuloCuentasBancarias() {
  if (!contenedorCuentasBancarias) return;

  try {
    if (!vistaCuentasBancariasCargada) {
      const respuesta = await fetch("cuentas_bancarias/vista_cuentas_bancarias.html");
      if (!respuesta.ok) {
        throw new Error("No se pudo cargar la vista de Cuentas Bancarias");
      }

      contenedorCuentasBancarias.innerHTML = await respuesta.text();
      vistaCuentasBancariasCargada = true;

      if (typeof inicializarEventosCuentasBancarias === "function") {
        inicializarEventosCuentasBancarias();
      }
    }

    if (typeof configurarPermisosCuentasBancarias === "function") {
      configurarPermisosCuentasBancarias(Boolean(usuarioActual?.puede_editar));
    }

    if (typeof cargarModuloCuentasBancarias === "function") {
      await cargarModuloCuentasBancarias();
    }
  } catch (error) {
    console.error("Error al abrir el módulo de Cuentas Bancarias:", error);
  }
}

// Función modular para cargar inversiones/vista_inversiones.html una sola vez
async function abrirModuloInversiones() {
  if (!contenedorInversiones) return;

  try {
    if (!vistaInversionesCargada) {
      const respuesta = await fetch("inversiones/vista_inversiones.html");
      if (!respuesta.ok) {
        throw new Error("No se pudo cargar la vista de Inversiones");
      }

      contenedorInversiones.innerHTML = await respuesta.text();
      vistaInversionesCargada = true;

      if (typeof inicializarEventosInversiones === "function") {
        inicializarEventosInversiones();
      }
    }

    if (typeof configurarPermisosInversiones === "function") {
      configurarPermisosInversiones(Boolean(usuarioActual?.puede_editar));
    }

    if (typeof cargarModuloInversiones === "function") {
      await cargarModuloInversiones();
    }
  } catch (error) {
    console.error("Error al abrir el módulo de Inversiones:", error);
  }
}

// Función modular para cargar cartera/vista_cartera.html una sola vez
async function abrirModuloCartera() {
  if (!contenedorCartera) return;

  try {
    if (!vistaCarteraCargada) {
      const respuesta = await fetch("cartera/vista_cartera.html");
      if (!respuesta.ok) {
        throw new Error("No se pudo cargar la vista de Cartera");
      }

      contenedorCartera.innerHTML = await respuesta.text();
      vistaCarteraCargada = true;

      if (typeof inicializarEventosCartera === "function") {
        inicializarEventosCartera();
      }
    }

    if (typeof configurarPermisosCartera === "function") {
      configurarPermisosCartera(Boolean(usuarioActual?.puede_editar));
    }

    if (typeof cargarModuloCartera === "function") {
      await cargarModuloCartera();
    }
  } catch (error) {
    console.error("Error al abrir el módulo de Cartera:", error);
  }
}

// Función modular para cargar reportes/vista_reportes.html una sola vez
async function abrirModuloReportes() {
  if (!contenedorReportes) return;

  try {
    if (!vistaReportesCargada) {
      const respuesta = await fetch("reportes/vista_reportes.html");
      if (!respuesta.ok) {
        throw new Error("No se pudo cargar la vista de Reportes Financieros");
      }

      contenedorReportes.innerHTML = await respuesta.text();
      vistaReportesCargada = true;

      if (typeof inicializarEventosReportes === "function") {
        inicializarEventosReportes();
      }
    }

    if (typeof cargarModuloReportes === "function") {
      await cargarModuloReportes();
    }
  } catch (error) {
    console.error("Error al abrir el módulo de Reportes Financieros:", error);
  }
}

// [NUEVO] Función modular para cargar usuarios/vista_restablecer_clave.html una sola vez
async function abrirModuloAdminUsuarios() {
  if (!contenedorAdminUsuarios || !usuarioActual?.puede_editar) return;

  try {
    if (!vistaAdminUsuariosCargada) {
      const respuesta = await fetch("usuarios/vista_restablecer_clave.html");
      if (!respuesta.ok) {
        throw new Error("No se pudo cargar la vista de administración de usuarios");
      }

      contenedorAdminUsuarios.innerHTML = await respuesta.text();
      vistaAdminUsuariosCargada = true;

      if (typeof inicializarEventosAdminUsuarios === "function") {
        inicializarEventosAdminUsuarios();
      }
    }

    if (typeof configurarPermisosAdminUsuarios === "function") {
      configurarPermisosAdminUsuarios(Boolean(usuarioActual?.puede_editar));
    }

    if (typeof cargarUsuariosParaAdmin === "function") {
      await cargarUsuariosParaAdmin();
    }
  } catch (error) {
    console.error("Error al abrir el módulo de Usuarios y Claves:", error);
  }
}

// Cierra sesión borrando el token, limpiando el estado y ocultando vistas modulares abiertas
btnCerrarSesion.addEventListener("click", () => {
  sessionStorage.removeItem("betania_token");
  usuarioActual = null;
  if (contenedorIngresosGastos) contenedorIngresosGastos.classList.add("oculto");
  if (contenedorCajaMenor) contenedorCajaMenor.classList.add("oculto");
  if (contenedorCuentasBancarias) contenedorCuentasBancarias.classList.add("oculto");
  if (contenedorInversiones) contenedorInversiones.classList.add("oculto");
  if (contenedorCartera) contenedorCartera.classList.add("oculto");
  if (contenedorReportes) contenedorReportes.classList.add("oculto");
  if (contenedorAdminUsuarios) contenedorAdminUsuarios.classList.add("oculto");
  vistaPanel.classList.add("oculto");
  vistaLogin.classList.remove("oculto");
});

// Si el usuario recarga la página, comprueba con /auth/me si su token sigue siendo válido
async function restaurarSesionSiExiste() {
  const token = sessionStorage.getItem("betania_token");
  if (!token) return;

  try {
    const respuesta = await fetch(`${API_BASE_URL}/auth/me`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (!respuesta.ok) {
      sessionStorage.removeItem("betania_token");
      return;
    }
    const usuario = await respuesta.json();
    await mostrarPanelUsuario(usuario);
  } catch {
    sessionStorage.removeItem("betania_token");
  }
}

restaurarSesionSiExiste();