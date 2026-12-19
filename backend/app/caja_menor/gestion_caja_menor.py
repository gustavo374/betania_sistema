from datetime import date
from typing import Literal, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.orm import Session
from app.database import get_db
from app.security import obtener_usuario_actual, requerir_tesorero

router = APIRouter(prefix="/caja-menor", tags=["Caja Menor"])

TipoMovimientoCaja = Literal["INGRESO", "GASTO"]


class MovimientoCajaMenorCreate(BaseModel):
    fecha: date
    tipo: TipoMovimientoCaja
    concepto: str = Field(min_length=2, max_length=200)
    observaciones: Optional[str] = Field(default=None, max_length=500)
    monto: float = Field(gt=0)


def _obtener_saldo_actual_caja_menor(db: Session) -> float:
    """Retorna el último saldo resultante registrado en caja menor o 0 si aún no hay movimientos."""
    saldo = db.execute(
        text(
            """
            SELECT COALESCE(
                (SELECT saldo_resultante FROM caja_menor_movimientos ORDER BY id DESC LIMIT 1),
                0
            )
            """
        )
    ).scalar()
    return float(saldo or 0)


@router.get("/movimientos")
def listar_movimientos_caja_menor(
    fecha_inicio: Optional[date] = Query(default=None),
    fecha_fin: Optional[date] = Query(default=None),
    tipo: Optional[TipoMovimientoCaja] = Query(default=None),
    usuario_actual: dict = Depends(obtener_usuario_actual),
    db: Session = Depends(get_db),
):
    """Consulta el saldo actual y el historial de movimientos de caja menor."""
    condiciones = ["1=1"]
    params: dict = {}

    if fecha_inicio:
        condiciones.append("cm.fecha >= :fecha_inicio")
        params["fecha_inicio"] = fecha_inicio
    if fecha_fin:
        condiciones.append("cm.fecha <= :fecha_fin")
        params["fecha_fin"] = fecha_fin
    if tipo:
        condiciones.append("cm.tipo = :tipo")
        params["tipo"] = tipo

    where_sql = " AND ".join(condiciones)

    filas = db.execute(
        text(
            f"""
            SELECT cm.id, cm.fecha, cm.tipo, cm.concepto,
                   cm.observaciones, cm.monto, cm.saldo_resultante,
                   cm.creado_en, u.nombre_completo AS registrado_por
            FROM caja_menor_movimientos cm
            JOIN usuarios u ON u.id = cm.registrado_por_id
            WHERE {where_sql}
            ORDER BY cm.id DESC
            """
        ),
        params,
    ).mappings().all()

    items = [
        dict(
            f,
            monto=float(f["monto"]),
            saldo_resultante=float(f["saldo_resultante"]),
        )
        for f in filas
    ]

    return {
        "saldo_actual": _obtener_saldo_actual_caja_menor(db),
        "items": items,
    }


@router.post("/movimientos", status_code=status.HTTP_201_CREATED)
def registrar_movimiento_caja_menor(
    payload: MovimientoCajaMenorCreate,
    tesorero: dict = Depends(requerir_tesorero),
    db: Session = Depends(get_db),
):
    """Registra un ingreso o gasto en caja menor y calcula el nuevo saldo resultante."""
    saldo_anterior = _obtener_saldo_actual_caja_menor(db)

    if payload.tipo == "INGRESO":
        nuevo_saldo = saldo_anterior + float(payload.monto)
    else:
        if float(payload.monto) > saldo_anterior:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Saldo insuficiente en caja menor. Saldo disponible: {saldo_anterior:.2f}",
            )
        nuevo_saldo = saldo_anterior - float(payload.monto)

    fila = db.execute(
        text(
            """
            INSERT INTO caja_menor_movimientos
                (fecha, tipo, concepto, observaciones, monto, saldo_resultante, registrado_por_id, creado_en)
            VALUES
                (:fecha, :tipo, :concepto, :observaciones, :monto, :saldo_resultante, :usuario_id, NOW())
            RETURNING id, fecha, tipo, concepto, observaciones, monto, saldo_resultante, creado_en
            """
        ),
        {
            "fecha": payload.fecha,
            "tipo": payload.tipo,
            "concepto": payload.concepto.strip(),
            "observaciones": payload.observaciones.strip() if payload.observaciones else None,
            "monto": payload.monto,
            "saldo_resultante": nuevo_saldo,
            "usuario_id": tesorero["id"],
        },
    ).mappings().first()

    db.commit()
    return dict(
        fila,
        monto=float(fila["monto"]),
        saldo_resultante=float(fila["saldo_resultante"]),
    )