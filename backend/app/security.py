from datetime import datetime, timedelta, timezone
import bcrypt
import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from sqlalchemy import text
from sqlalchemy.orm import Session
from app.config import settings
from app.database import get_db

ALGORITHM = "HS256"
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/auth/login")


def hashear_password(password_plano: str) -> str:
    salt = bcrypt.gensalt()
    return bcrypt.hashpw(password_plano.encode("utf-8"), salt).decode("utf-8")


def verificar_password(password_plano: str, password_hash: str) -> bool:
    try:
        return bcrypt.checkpw(
            password_plano.encode("utf-8"),
            password_hash.encode("utf-8"),
        )
    except ValueError:
        return False


def crear_token_acceso(datos: dict) -> str:
    carga = datos.copy()
    expira = datetime.now(timezone.utc) + timedelta(
        minutes=settings.access_token_expire_minutes
    )
    carga.update({"exp": expira})
    return jwt.encode(carga, settings.secret_key, algorithm=ALGORITHM)


def obtener_usuario_actual(
    token: str = Depends(oauth2_scheme),
    db: Session = Depends(get_db),
) -> dict:
    credenciales_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="No se pudieron validar las credenciales o el token expiró",
        headers={"WWW-Authenticate": "Bearer"},
    )
    try:
        payload = jwt.decode(token, settings.secret_key, algorithms=[ALGORITHM])
        usuario_id: str | None = payload.get("sub")
        if usuario_id is None:
            raise credenciales_exception
    except jwt.PyJWTError:
        raise credenciales_exception

    fila = db.execute(
        text(
            """
            SELECT id, nombre_completo, usuario, correo, rol, activo
            FROM usuarios
            WHERE id = :id
            """
        ),
        {"id": int(usuario_id)},
    ).mappings().first()

    if not fila or not fila["activo"]:
        raise credenciales_exception

    return dict(fila)


def requerir_tesorero(usuario_actual: dict = Depends(obtener_usuario_actual)) -> dict:
    if usuario_actual["rol"] != "TESORERO":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Acceso denegado: solo el Tesorero puede registrar, modificar o eliminar información.",
        )
    return usuario_actual