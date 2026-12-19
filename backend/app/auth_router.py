from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy import text
from sqlalchemy.orm import Session
from app.database import get_db
from app.security import (
    crear_token_acceso,
    hashear_password,
    obtener_usuario_actual,
    requerir_tesorero,
    verificar_password,
)

router = APIRouter(prefix="/auth", tags=["Autenticación y Roles"])


@router.post("/inicializar-claves-demo")
def inicializar_claves_demo(db: Session = Depends(get_db)):
    clave_inicial = "Betania2026*"
    hash_generado = hashear_password(clave_inicial)

    resultado = db.execute(
        text(
            """
            UPDATE usuarios
            SET password_hash = :hash_pw
            WHERE password_hash = 'CAMBIAR_POR_HASH_BCRYPT'
            """
        ),
        {"hash_pw": hash_generado},
    )
    db.commit()

    return {
        "usuarios_actualizados": resultado.rowcount,
        "clave_temporal_asignada": clave_inicial,
        "nota": "Usa esta clave con los usuarios: tesorero, pastor o consistorio.",
    }


@router.post("/login")
def iniciar_sesion(
    form_data: OAuth2PasswordRequestForm = Depends(),
    db: Session = Depends(get_db),
):
    usuario_db = db.execute(
        text(
            """
            SELECT id, nombre_completo, usuario, correo, password_hash, rol, activo
            FROM usuarios
            WHERE usuario = :usuario
            """
        ),
        {"usuario": form_data.username.strip()},
    ).mappings().first()

    if not usuario_db or not usuario_db["activo"]:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Usuario o contraseña incorrectos",
        )

    if not verificar_password(form_data.password, usuario_db["password_hash"]):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Usuario o contraseña incorrectos",
        )

    token = crear_token_acceso(
        {"sub": str(usuario_db["id"]), "rol": usuario_db["rol"]}
    )

    return {
        "access_token": token,
        "token_type": "bearer",
        "usuario": {
            "id": usuario_db["id"],
            "nombre_completo": usuario_db["nombre_completo"],
            "usuario": usuario_db["usuario"],
            "rol": usuario_db["rol"],
            "puede_editar": usuario_db["rol"] == "TESORERO",
        },
    }


@router.get("/me")
def perfil_actual(usuario_actual: dict = Depends(obtener_usuario_actual)):
    return {
        **usuario_actual,
        "puede_editar": usuario_actual["rol"] == "TESORERO",
    }


@router.get("/prueba-permiso-tesorero")
def prueba_solo_tesorero(tesorero: dict = Depends(requerir_tesorero)):
    return {
        "mensaje": f"Permiso concedido a {tesorero['nombre_completo']} ({tesorero['rol']})."
    }