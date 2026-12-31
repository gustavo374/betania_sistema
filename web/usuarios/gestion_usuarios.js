// ============================================================================
// MÓDULO ADMINISTRATIVO: RESTABLECIMIENTO DE CLAVES (TESORERO)
// ============================================================================

function configurarPermisosAdminUsuarios(puedeEditar) {
  const seccion = document.getElementById("seccion-admin-usuarios");
  if (seccion) {
    seccion.classList.toggle("oculto", !Boolean(puedeEditar));
  }
}

async function cargarUsuariosParaAdmin() {
  const token = sessionStorage.getItem("betania_token");
  const select = document.getElementById("admin-usuario-select");
  if (!token || !select) return;

  try {
    const resp = await fetch(`${API_BASE_URL}/usuarios`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!resp.ok) return;

    const datos = await resp.json();
    select.innerHTML =
      '<option value="">Seleccione un usuario...</option>' +
      (datos.items || [])
        .map(
          (u) =>
            `<option value="${u.id}">${u.nombre_completo} (${u.usuario}) - ${u.rol}</option>`
        )
        .join("");
  } catch (error) {
    console.error("Error cargando lista de usuarios:", error);
  }
}

function inicializarEventosAdminUsuarios() {
  const form = document.getElementById("form-restablecer-clave-admin");
  const btn = document.getElementById("btn-restablecer-clave-admin");
  const msg = document.getElementById("admin-clave-mensaje");

  if (!form || form.dataset.eventoRegistrado) return;
  form.dataset.eventoRegistrado = "true";

  form.addEventListener("submit", async (e) => {
    e.preventDefault();

    const token = sessionStorage.getItem("betania_token");
    if (!token) {
      alert("Su sesión ha expirado. Inicie sesión nuevamente.");
      return;
    }

    const usuarioId = document.getElementById("admin-usuario-select").value;
    const claveNueva = document.getElementById("admin-clave-nueva").value;
    const confirmarClave = document.getElementById("admin-confirmar-clave").value;

    if (!usuarioId) {
      alert("Seleccione un usuario.");
      return;
    }

    if (claveNueva !== confirmarClave) {
      alert("La nueva contraseña y su confirmación no coinciden.");
      return;
    }

    if (btn) {
      btn.disabled = true;
      btn.textContent = "Actualizando...";
    }

    try {
      const resp = await fetch(`${API_BASE_URL}/usuarios/${usuarioId}/clave`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          clave_nueva: claveNueva,
          confirmar_clave: confirmarClave,
        }),
      });

      const datos = await resp.json();
      if (!resp.ok) {
        alert(datos.detail || "No se pudo restablecer la contraseña.");
        return;
      }

      form.reset();
      if (msg) {
        msg.textContent = datos.mensaje || "Contraseña restablecida correctamente.";
        msg.classList.remove("oculto");
      }
    } catch (error) {
      console.error("Error restableciendo clave:", error);
      alert("Error de conexión con el servidor.");
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = "Restablecer Contraseña";
      }
    }
  });
}