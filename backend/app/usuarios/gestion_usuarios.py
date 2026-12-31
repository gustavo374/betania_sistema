from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Path, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.orm import Session
from app.database import get_db
from app.security import hashear_password, requerir_tesorero

# Router independiente para administración de usuarios y restablecimiento de claves
router = APIRouter(prefix="/usuarios", tags=["Administración de Usuarios"])


class RestablecerClaveAdminRequest(BaseModel):
    """Esquema de validación para asignar una nueva contraseña desde administración."""
    clave_nueva: str = Field(min_length=8, max_length=128)
    confirmar_clave: str = Field(min_length=8, max_length=128)


@router.get("")
def listar_usuarios_admin(
    incluir_inactivos: bool = Query(default=False),
    tesorero: dict = Depends(requerir_tesorero),  # Solo TESORERO puede listar usuarios
    db: Session = Depends(get_db),
):
    """Lista los usuarios sin exponer password_hash para poblar el selector de restablecimiento."""
    condicion_activo = "" if incluir_inactivos else "WHERE activo = TRUE"

    filas = db.execute(
        text(
            f"""
            SELECT id, nombre_completo, usuario, correo, rol, activo, creado_en
            FROM usuarios
            {condicion_activo}
            ORDER BY nombre_completo ASC, id ASC
            """
        )
    ).mappings().all()

    return {"items": [dict(f, activo=bool(f["activo"])) for f in filas]}


@router.patch("/{usuario_id}/clave", status_code=status.HTTP_200_OK)
def restablecer_clave_usuario_admin(
    payload: RestablecerClaveAdminRequest,
    usuario_id: int = Path(gt=0),
    tesorero: dict = Depends(requerir_tesorero),  # Restringe el restablecimiento a TESORERO
    db: Session = Depends(get_db),
):
    """Restablece la contraseña de un usuario activo generando su hash en password_hash."""
    # Verifica que ambas entradas coincidan antes de tocar la base de datos
    if payload.clave_nueva != payload.confirmar_clave:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="La nueva contraseña y su confirmación no coinciden.",
        )

    # Consulta el usuario destino validando existencia y estado activo
    usuario_destino = db.execute(
        text(
            """
            SELECT id, usuario, nombre_completo, rol, activo
            FROM usuarios
            WHERE id = :id
            """
        ),
        {"id": usuario_id},
    ).mappings().first()

    if not usuario_destino:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Usuario no encontrado.",
        )

    if not bool(usuario_destino["activo"]):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No se puede restablecer la clave de un usuario inactivo.",
        )

    # Genera el hash seguro y actualiza únicamente password_hash
    nuevo_hash = hashear_password(payload.clave_nueva)

    db.execute(
        text(
            """
            UPDATE usuarios
            SET password_hash = :password_hash
            WHERE id = :id
            """
        ),
        {"password_hash": nuevo_hash, "id": usuario_id},
    )
    db.commit()

    return {
        "mensaje": f"Contraseña restablecida para {usuario_destino['nombre_completo']} ({usuario_destino['usuario']}).",
        "usuario_id": usuario_destino["id"],
        "restablecido_por_id": tesorero["id"],
    }