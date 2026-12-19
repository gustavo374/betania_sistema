from datetime import date
from typing import Literal, Optional
from fastapi import APIRouter, Depends, HTTPException, Path, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.orm import Session
from app.database import get_db
from app.security import obtener_usuario_actual, requerir_tesorero

# Router independiente con prefijo /inversiones para aislar los endpoints del módulo
router = APIRouter(prefix="/inversiones", tags=["Inversiones"])

# Estados permitidos según la regla de negocio y esquema de la tabla inversiones
EstadoInversion = Literal["VIGENTE", "REDIMIDA", "VENCIDA"]


class InversionCreate(BaseModel):
    """Esquema de validación para registrar una nueva inversión en PostgreSQL."""
    entidad_o_instrumento: str = Field(min_length=2, max_length=200)
    valor_invertido: float = Field(gt=0)
    rentabilidad_generada: float = Field(ge=0, default=0)
    tasa_porcentaje: Optional[float] = Field(default=None, ge=0)
    fecha_inicio: date
    fecha_vencimiento: date
    observaciones: Optional[str] = Field(default=None, max_length=500)


class InversionAjusteUpdate(BaseModel):
    """Esquema para sumar rentabilidad adicional y/o cambiar el estado de una inversión."""
    rentabilidad_adicional: float = Field(ge=0, default=0)
    estado: Optional[EstadoInversion] = None
    observaciones: Optional[str] = Field(default=None, max_length=500)


def _obtener_total_inversiones_vigentes(db: Session) -> float:
    """Suma el valor total (valor_invertido + rentabilidad_generada) de inversiones VIGENTES."""
    total = db.execute(
        text(
            """
            SELECT COALESCE(SUM(valor_invertido + rentabilidad_generada), 0)
            FROM inversiones
            WHERE estado = 'VIGENTE'
            """
        )
    ).scalar()
    return float(total or 0)


@router.get("")
def listar_inversiones(
    estado: Optional[EstadoInversion] = Query(default=None),
    buscar: Optional[str] = Query(default=None),
    usuario_actual: dict = Depends(obtener_usuario_actual),  # Consulta abierta a usuarios autenticados
    db: Session = Depends(get_db),
):
    """Devuelve el total vigente y el listado de inversiones aplicando filtros opcionales."""
    condiciones = ["1=1"]
    params: dict = {}

    # Filtra por estado si se selecciona uno ('VIGENTE', 'REDIMIDA' o 'VENCIDA')
    if estado:
        condiciones.append("inv.estado = :estado")
        params["estado"] = estado

    # Filtra por coincidencia parcial en entidad_o_instrumento
    if buscar and buscar.strip():
        condiciones.append("LOWER(inv.entidad_o_instrumento) LIKE :buscar")
        params["buscar"] = f"%{buscar.strip().lower()}%"

    where_sql = " AND ".join(condiciones)

    # Consulta las inversiones unidas con usuarios para mostrar quién registró cada operación
    filas = db.execute(
        text(
            f"""
            SELECT inv.id, inv.entidad_o_instrumento,
                   inv.valor_invertido, inv.rentabilidad_generada,
                   (inv.valor_invertido + inv.rentabilidad_generada) AS valor_total,
                   inv.tasa_porcentaje, inv.fecha_inicio, inv.fecha_vencimiento,
                   inv.estado, inv.observaciones, inv.creado_en,
                   u.nombre_completo AS registrado_por
            FROM inversiones inv
            JOIN usuarios u ON u.id = inv.registrado_por_id
            WHERE {where_sql}
            ORDER BY inv.id DESC
            """
        ),
        params,
    ).mappings().all()

    # Normaliza campos numéricos para la respuesta JSON
    items = [
        dict(
            f,
            valor_invertido=float(f["valor_invertido"]),
            rentabilidad_generada=float(f["rentabilidad_generada"]),
            valor_total=float(f["valor_total"]),
            tasa_porcentaje=float(f["tasa_porcentaje"]) if f["tasa_porcentaje"] is not None else None,
        )
        for f in filas
    ]

    return {
        "total_vigente": _obtener_total_inversiones_vigentes(db),
        "items": items,
    }


@router.post("", status_code=status.HTTP_201_CREATED)
def crear_inversion(
    payload: InversionCreate,
    tesorero: dict = Depends(requerir_tesorero),  # Solo el rol TESORERO puede crear inversiones
    db: Session = Depends(get_db),
):
    """Registra una nueva inversión en estado VIGENTE (exclusivo para TESORERO)."""
    # Valida coherencia cronológica entre fecha de inicio y fecha de vencimiento
    if payload.fecha_vencimiento < payload.fecha_inicio:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="La fecha de vencimiento no puede ser anterior a la fecha de inicio.",
        )

    # Inserta el registro respetando las columnas reales de la tabla inversiones
    fila = db.execute(
        text(
            """
            INSERT INTO inversiones
                (entidad_o_instrumento, valor_invertido, rentabilidad_generada,
                 tasa_porcentaje, fecha_inicio, fecha_vencimiento,
                 estado, observaciones, registrado_por_id, creado_en)
            VALUES
                (:entidad_o_instrumento, :valor_invertido, :rentabilidad_generada,
                 :tasa_porcentaje, :fecha_inicio, :fecha_vencimiento,
                 'VIGENTE', :observaciones, :usuario_id, NOW())
            RETURNING id, entidad_o_instrumento, valor_invertido, rentabilidad_generada,
                      (valor_invertido + rentabilidad_generada) AS valor_total,
                      tasa_porcentaje, fecha_inicio, fecha_vencimiento,
                      estado, observaciones, creado_en
            """
        ),
        {
            "entidad_o_instrumento": payload.entidad_o_instrumento.strip(),
            "valor_invertido": payload.valor_invertido,
            "rentabilidad_generada": payload.rentabilidad_generada,
            "tasa_porcentaje": payload.tasa_porcentaje,
            "fecha_inicio": payload.fecha_inicio,
            "fecha_vencimiento": payload.fecha_vencimiento,
            "observaciones": payload.observaciones.strip() if payload.observaciones else None,
            "usuario_id": tesorero["id"],
        },
    ).mappings().first()

    db.commit()  # Confirma la transacción en PostgreSQL

    return dict(
        fila,
        valor_invertido=float(fila["valor_invertido"]),
        rentabilidad_generada=float(fila["rentabilidad_generada"]),
        valor_total=float(fila["valor_total"]),
        tasa_porcentaje=float(fila["tasa_porcentaje"]) if fila["tasa_porcentaje"] is not None else None,
    )


@router.patch("/{inversion_id}")
def actualizar_inversion(
    payload: InversionAjusteUpdate,
    inversion_id: int = Path(gt=0),
    tesorero: dict = Depends(requerir_tesorero),  # Solo TESORERO puede actualizar o redimir
    db: Session = Depends(get_db),
):
    """Suma rentabilidad adicional y/o actualiza el estado a VIGENTE, REDIMIDA o VENCIDA."""
    actual = db.execute(
        text(
            """
            SELECT id, rentabilidad_generada, estado, observaciones
            FROM inversiones
            WHERE id = :id
            """
        ),
        {"id": inversion_id},
    ).mappings().first()

    if not actual:
        raise HTTPException(status_code=404, detail="Inversión no encontrada")

    # Calcula el nuevo rendimiento acumulado y conserva el estado actual si no se envía uno nuevo
    nuevo_rendimiento = float(actual["rentabilidad_generada"]) + float(payload.rentabilidad_adicional)
    nuevo_estado = payload.estado or actual["estado"]
    nuevas_obs = (
        payload.observaciones.strip()
        if payload.observaciones is not None
        else actual["observaciones"]
    )

    fila = db.execute(
        text(
            """
            UPDATE inversiones
            SET rentabilidad_generada = :rentabilidad_generada,
                estado = :estado,
                observaciones = :observaciones
            WHERE id = :id
            RETURNING id, entidad_o_instrumento, valor_invertido, rentabilidad_generada,
                      (valor_invertido + rentabilidad_generada) AS valor_total,
                      tasa_porcentaje, fecha_inicio, fecha_vencimiento,
                      estado, observaciones, creado_en
            """
        ),
        {
            "id": inversion_id,
            "rentabilidad_generada": nuevo_rendimiento,
            "estado": nuevo_estado,
            "observaciones": nuevas_obs,
        },
    ).mappings().first()

    db.commit()

    return dict(
        fila,
        valor_invertido=float(fila["valor_invertido"]),
        rentabilidad_generada=float(fila["rentabilidad_generada"]),
        valor_total=float(fila["valor_total"]),
        tasa_porcentaje=float(fila["tasa_porcentaje"]) if fila["tasa_porcentaje"] is not None else None,
    )