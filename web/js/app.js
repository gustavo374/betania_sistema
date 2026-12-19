// URL base de tu API FastAPI en ejecución
const API_BASE_URL = "http://127.0.0.1:8000";

// Referencias a elementos de la interfaz
const vistaLogin = document.getElementById("vista-login");
const vistaPanel = document.getElementById("vista-panel");
const formLogin = document.getElementById("form-login");
const mensajeErrorLogin = document.getElementById("mensaje-error-login");
const btnIngresar = document.getElementById("btn-ingresar");
const btnCerrarSesion = document.getElementById("btn-cerrar-sesion");

const badgeRol = document.getElementById("badge-rol");
const subtituloUsuario = document.getElementById("subtitulo-usuario");
const bannerPermisos = document.getElementById("banner-permisos");
const accionesTesorero = document.getElementById("acciones-tesorero");
const tituloModulo = document.getElementById("titulo-modulo");
const tituloDetalleModulo = document.getElementById("titulo-detalle-modulo");
const descripcionModulo = document.getElementById("descripcion-modulo");

const contenedorIngresosGastos = document.getElementById("contenedor-ingresos-gastos");
const contenedorCajaMenor = document.getElementById("contenedor-caja-menor");
const contedorCuentasBancarias = document.getElementById("contenedor-cuentas-bancarias");
const contenedorInversiones = document.getElementById("contenedor-inversiones");

// Estado de la sesión actual y control de carga única para la vista de Ingresos y Gastos
let usuarioActual = null;
let vistaIngresosGastosCargada = false;
let vistaCajaMenorCargada = false;
let vistaCuentasBancariasCargada = false;
let vistaInversionesCargada = false;

// Descripciones claras por módulo para usuarios no técnicos
const INFO_MODULOS = {
  resumen: {
    titulo: "Resumen General",
    detalle: "Vista consolidada de caja menor, saldos bancarios, inversiones vigentes y resultado del período."
  },
  "caja-menor": {
    titulo: "Caja Menor",
    detalle: "Control del saldo disponible e historial de ingresos y gastos menores."
  },
  bancos: {
    titulo: "Cuentas Bancarias",
    detalle: "Consulta de saldos bancarios, movimientos y proceso de conciliación."
  },
  inversiones: {
    titulo: "Inversiones",
    detalle: "Seguimiento del valor invertido, rentabilidad generada, fechas de vencimiento y estado."
  },
  cartera: {
    titulo: "Cuentas por Cobrar y por Pagar",
    detalle: "Control de obligaciones a favor de la iglesia y compromisos pendientes con terceros."
  },
  "ingresos-gastos": {
    titulo: "Ingresos y Gastos",
    detalle: "Clasificación de diezmos, ofrendas, donaciones, actividades especiales, gastos fijos y gastos variables."
  },
  reportes: {
    titulo: "Reportes Financieros (Excel y PDF)",
    detalle: "Generación de estados financieros, flujo de caja y consolidados mensuales y anuales listos para exportar."
  }
};

// Inicia sesión enviando usuario y contraseña a POST /auth/login
formLogin.addEventListener("submit", async (evento) => {
  evento.preventDefault();
  mensajeErrorLogin.classList.add("oculto");
  btnIngresar.disabled = true;
  btnIngresar.textContent = "Verificando...";

  const usuario = document.getElementById("usuario").value.trim();
  const password = document.getElementById("password").value;

  // OAuth2PasswordRequestForm de FastAPI espera formato x-www-form-urlencoded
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

    // Guarda el token en sesión del navegador y abre el tablero
    sessionStorage.setItem("betania_token", datos.access_token);
    mostrarPanelUsuario(datos.usuario);
    formLogin.reset();
  } catch (error) {
    mensajeErrorLogin.textContent = error.message;
    mensajeErrorLogin.classList.remove("oculto");
  } finally {
    btnIngresar.disabled = false;
    btnIngresar.textContent = "Ingresar al sistema";
  }
});

// Ajusta el tablero según el rol recibido (TESORERO vs PASTOR / CONSISTORIO)
async function mostrarPanelUsuario(usuario) {
  usuarioActual = usuario;
  vistaLogin.classList.add("oculto");
  vistaPanel.classList.remove("oculto");

  badgeRol.textContent = usuario.rol;
  subtituloUsuario.textContent = `Sesión activa: ${usuario.nombre_completo} (${usuario.usuario})`;

  if (usuario.puede_editar) {
    // Rol TESORERO: habilita acciones de escritura/edición
    bannerPermisos.textContent = "Modo Administración (Tesorero)";
    bannerPermisos.classList.add("editor");
    accionesTesorero.classList.remove("oculto");
  } else {
    // Roles PASTOR y CONSISTORIO: solo consulta
    bannerPermisos.textContent = "Modo Solo Consulta";
    bannerPermisos.classList.remove("editor");
    accionesTesorero.classList.add("oculto");
  }
  // Consulta GET /resumen y actualiza las 4 tarjetas con los valores reales de PostgreSQL
  if (typeof cargarTarjetasResumen === "function"){
  await cargarTarjetasResumen();
  }

  // Si la vista de Ingresos y Gastos ya fue cargada antes, actualiza sus permisos al cambiar de usuario
  if (vistaIngresosGastosCargada && typeof configurarPermisosIngresosGastos === "function") {
    configurarPermisosIngresosGastos(Boolean(usuario.puede_editar));
  }

  // si la vista caja menor ya fue cargada antes, actuliza sus permisos al cambiar de usuario
  if (vistaCajaMenorCargada && typeof configurarPermisosCajaMenor === "function"){
    configurarPermisosCajaMenor(Boolean(usuario.puede_editar));
  }

  // Si la vista de cuentas bancarias y fue cargada antes, actualiza sus permisos al cambiar de usuario
  if (vistaCuentasBancariasCargada && typeof configurarPermisosCuentasBancarias === "function") {
    configurarPermisosCuentasBancarias(Boolean(usuario.puede_editar));
  }

  // [NUEVO] si la vista inversiones ya fue cargada antes, actuliza sus permisos al cambiar de usuario
  if (vistaInversionesCargada && typeof configurarPermisosInversiones === "function") {
    configurarPermisosInversiones(Boolean(usuario.puede_editar));
  }
}

// Navegación entre módulos en la barra lateral
document.querySelectorAll(".nav-item").forEach((boton) => {
  boton.addEventListener("click", async () => {
    document.querySelectorAll(".nav-item").forEach((b) => b.classList.remove("active"));
    boton.classList.add("active");

    const clave = boton.dataset.modulo;
    const info = INFO_MODULOS[clave];
    if (info) {
      tituloModulo.textContent = info.titulo;
      tituloDetalleModulo.textContent = info.titulo;
      descripcionModulo.textContent = info.detalle;
    }

   // Muestra el contenedor de Ingresos y Gastos solo cuando se selecciona esa opción del menú
    const esIngresosGastos = clave === "ingresos-gastos";
    if (contenedorIngresosGastos) {
      contenedorIngresosGastos.classList.toggle("oculto", !esIngresosGastos);
    } 

   // Muestra el contenedor de Caja Menor solo cuando corresponde
    const esCajaMenor = clave === "caja-menor";
    if (contenedorCajaMenor) {
    contenedorCajaMenor.classList.toggle("oculto", !esCajaMenor);
   }
   //  Muestra el contenedor de cuentas bancarias solo cuando corresponde
    const esBancos = clave === "bancos";
    if (contedorCuentasBancarias) {
      contedorCuentasBancarias.classList.toggle("oculto", !esBancos);
    }
   // [NUEVO] Muestra el contenedor de inversiones solo cuando corresponde
    const esInversiones = clave === "inversiones";
    if (contenedorInversiones) {
      contenedorInversiones.classList.toggle("oculto", !esInversiones);
    }
    // Carga el HTML del módulo la primera vez, enlaza eventos, aplica rol y consulta datos
    if (esIngresosGastos) {
      await abrirModuloIngresosGastos();
    } else if (esCajaMenor) {
      await abrirModuloCajaMenor();
    } else if (esBancos) {
      await abrirModuloCuentasBancarias();
    } else if (esInversiones) {
      await abrirModuloInversiones();
    }
  });
});

// Función modular para cargar ingresos_gastos/vista_ingresos_gastos.html una sola vez
async function abrirModuloIngresosGastos() {
  if (!contenedorIngresosGastos) return;

  try {
    // Solo descarga e inyecta el HTML la primera vez que el usuario entra al módulo
    if (!vistaIngresosGastosCargada) {
      const respuesta = await fetch("ingresos_gastos/vista_ingresos_gastos.html");
      if (!respuesta.ok) {
        throw new Error("No se pudo cargar la vista de Ingresos y Gastos");
      }

      contenedorIngresosGastos.innerHTML = await respuesta.text();
      vistaIngresosGastosCargada = true;

      // Enlaza los eventos de formularios y botón filtrar definidos en gestion_ingresos_gastos.js
      if (typeof inicializarEventosIngresosGastos === "function") {
        inicializarEventosIngresosGastos();
      }
    }

    // Muestra u oculta formularios y botones de editar/eliminar según si es TESORERO
    if (typeof configurarPermisosIngresosGastos === "function") {
      configurarPermisosIngresosGastos(Boolean(usuarioActual?.puede_editar));
    }

    // Consulta la API para llenar las tablas de ingresos y gastos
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
    // Solo descarga e inyecta el HTML la primera vez que se abre Caja Menor
    if (!vistaCajaMenorCargada) {
      const respuesta = await fetch("caja_menor/vista_caja_menor.html");
      if (!respuesta.ok) {
        throw new Error("No se pudo cargar la vista de Caja Menor");
      }

      contenedorCajaMenor.innerHTML = await respuesta.text();
      vistaCajaMenorCargada = true;

      // Enlaza los eventos del formulario y filtro definidos en caja_menor/gestion_caja_menor.js
      if (typeof inicializarEventosCajaMenor === "function") {
        inicializarEventosCajaMenor();
      }
    }

    // Aplica permisos según el rol activo (TESORERO puede registrar; PASTOR y CONSISTORIO solo consultan)
    if (typeof configurarPermisosCajaMenor === "function") {
      configurarPermisosCajaMenor(Boolean(usuarioActual?.puede_editar));
    }

    // Consulta la API para refrescar el saldo actual y el historial de movimientos
    if (typeof cargarModuloCajaMenor === "function") {
      await cargarModuloCajaMenor();
    }
  } catch (error) {
    console.error("Error al abrir el módulo de Caja Menor:", error);
  }
}

// [NUEVO] Funcion modular para cargar cuentas_bancarias/vista_cuentas_bancarias.html una sola vez
async function abrirModuloCuentasBancarias() {
  if (!contedorCuentasBancarias) return;

  try {
    if (!vistaCuentasBancariasCargada) {
      const respuesta = await fetch("cuentas_bancarias/vista_cuentas_bancarias.html");
      if (!respuesta.ok) {
        throw new error("No se pudo cargar la vista de cuentas bancarias");
      }

      contedorCuentasBancarias.innerHTML = await respuesta.text();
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
    console.error("Error al abrir el modulo de cuentas bancarias", error);
  }
}

// [NUEVO] Funcion modular para cargar inversiones/vista_inversiones.html una sola vez
async function abrirModuloInversiones() {
  if (!contenedorInversiones) return;

  try {
    if (!vistaInversionesCargada) {
      const respuesta = await fetch("inversiones/vista_inversiones.html");
      if (!respuesta.ok) {
        throw new error("No se pudo cargar la vista de inversiones");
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
    console.error("Error al abrir el modulo de inversiones", error);
  }
}

// [ACTUALIZADO] Cierra sesión borrando el token, limpiando el estado y ocultando vistas abiertas
btnCerrarSesion.addEventListener("click", () => {
  sessionStorage.removeItem("betania_token");
  usuarioActual = null;   // [NUEVO] Limpia el usuario en memoria
  if(contenedorIngresosGastos){
    contenedorIngresosGastos.classList.add("oculto"); // [NUEVO] Oculta el módulo al salir
  }
  if (contenedorCajaMenor){
    contenedorCajaMenor.classList.add("oculto");
  }
  if (contedorCuentasBancarias){
    contedorCuentasBancarias.classList.add("oculto");
  }
  if (contenedorInversiones){
    contenedorInversiones.classList.add("oculto");
  }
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
    mostrarPanelUsuario(usuario);
  } catch {
    sessionStorage.removeItem("betania_token");
  }
}

restaurarSesionSiExiste();