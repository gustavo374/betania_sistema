from datetime import date
from typing import Literal, Optional
from fastapi import APIRouter, Depends, HTTPException, Path, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.orm import Session
from app.database import get_db
from app.security import obtener_usuario_actual, requerir_tesorero

# Router independiente con prefijo /cartera para agrupar cuentas por cobrar y por pagar
router = APIRouter(prefix="/cartera", tags=["Cartera"])

# Estados válidos según la restricción CHECK de cuentas_por_cobrar
EstadoCuentaCobrar = Literal["PENDIENTE", "PARCIAL", "RECAUDADA"]

# Estados válidos según la restricción CHECK de cuentas_por_pagar
EstadoCuentaPagar = Literal["PENDIENTE", "PARCIAL", "PAGADA"]


class CuentaPorCobrarCreate(BaseModel):
    """Esquema de validación para registrar una nueva cuenta por cobrar."""
    deudor: str = Field(min_length=2, max_length=150)
    concepto: str = Field(min_length=2, max_length=220)
    monto_total: float = Field(gt=0)
    fecha_emision: Optional[date] = None
    fecha_vencimiento: date


class CuentaPorPagarCreate(BaseModel):
    """Esquema de validación para registrar una nueva cuenta por pagar."""
    acreedor_o_tercero: str = Field(min_length=2, max_length=150)
    concepto: str = Field(min_length=2, max_length=220)
    monto_total: float = Field(gt=0)
    fecha_emision: Optional[date] = None
    fecha_vencimiento: date


class AbonoCarteraUpdate(BaseModel):
    """Esquema para aplicar un abono (recaudo o pago) y recalcular saldo y estado."""
    monto_abono: float = Field(gt=0)


def _calcular_estado_cobrar(saldo_pendiente: float, monto_total: float) -> EstadoCuentaCobrar:
    """Determina el estado de una cuenta por cobrar según su saldo pendiente."""
    if saldo_pendiente <= 0:
        return "RECAUDADA"
    if saldo_pendiente < monto_total:
        return "PARCIAL"
    return "PENDIENTE"


def _calcular_estado_pagar(saldo_pendiente: float, monto_total: float) -> EstadoCuentaPagar:
    """Determina el estado de una cuenta por pagar según su saldo pendiente."""
    if saldo_pendiente <= 0:
        return "PAGADA"
    if saldo_pendiente < monto_total:
        return "PARCIAL"
    return "PENDIENTE"


def _obtener_totales_cartera(db: Session) -> dict:
    """Calcula el saldo pendiente total por cobrar y por pagar en la base de datos."""
    total_cobrar = db.execute(
        text("SELECT COALESCE(SUM(saldo_pendiente), 0) FROM cuentas_por_cobrar")
    ).scalar()
    total_pagar = db.execute(
        text("SELECT COALESCE(SUM(saldo_pendiente), 0) FROM cuentas_por_pagar")
    ).scalar()
    return {
        "total_por_cobrar": float(total_cobrar or 0),
        "total_por_pagar": float(total_pagar or 0),
    }


@router.get("/por-cobrar")
def listar_cuentas_por_cobrar(
    estado: Optional[EstadoCuentaCobrar] = Query(default=None),
    buscar: Optional[str] = Query(default=None),
    usuario_actual: dict = Depends(obtener_usuario_actual),  # Consulta abierta a usuarios autenticados
    db: Session = Depends(get_db),
):
    """Consulta cuentas por cobrar con filtros opcionales por estado o texto."""
    condiciones = ["1=1"]
    params: dict = {}

    if estado:
        condiciones.append("cxc.estado = :estado")
        params["estado"] = estado
    if buscar and buscar.strip():
        condiciones.append("(LOWER(cxc.deudor) LIKE :buscar OR LOWER(cxc.concepto) LIKE :buscar)")
        params["buscar"] = f"%{buscar.strip().lower()}%"

    where_sql = " AND ".join(condiciones)

    filas = db.execute(
        text(
            f"""
            SELECT cxc.id, cxc.deudor, cxc.concepto,
                   cxc.monto_total, cxc.saldo_pendiente,
                   (cxc.monto_total - cxc.saldo_pendiente) AS valor_recaudado,
                   cxc.fecha_emision, cxc.fecha_vencimiento,
                   cxc.estado, cxc.creado_en,
                   u.nombre_completo AS registrado_por
            FROM cuentas_por_cobrar cxc
            JOIN usuarios u ON u.id = cxc.registrado_por_id
            WHERE {where_sql}
            ORDER BY cxc.fecha_vencimiento ASC, cxc.id DESC
            """
        ),
        params,
    ).mappings().all()

    items = [
        dict(
            f,
            monto_total=float(f["monto_total"]),
            saldo_pendiente=float(f["saldo_pendiente"]),
            valor_recaudado=float(f["valor_recaudado"]),
        )
        for f in filas
    ]

    totales = _obtener_totales_cartera(db)
    return {**totales, "items": items}


@router.post("/por-cobrar", status_code=status.HTTP_201_CREATED)
def crear_cuenta_por_cobrar(
    payload: CuentaPorCobrarCreate,
    tesorero: dict = Depends(requerir_tesorero),  # Exclusivo del rol TESORERO
    db: Session = Depends(get_db),
):
    """Registra una cuenta por cobrar iniciando con saldo_pendiente igual a monto_total."""
    fecha_emision_real = payload.fecha_emision or date.today()
    if payload.fecha_vencimiento < fecha_emision_real:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="La fecha de vencimiento no puede ser anterior a la fecha de emisión.",
        )

    fila = db.execute(
        text(
            """
            INSERT INTO cuentas_por_cobrar
                (deudor, concepto, monto_total, saldo_pendiente,
                 fecha_emision, fecha_vencimiento, estado, registrado_por_id)
            VALUES
                (:deudor, :concepto, :monto_total, :saldo_pendiente,
                 :fecha_emision, :fecha_vencimiento, 'PENDIENTE', :usuario_id)
            RETURNING id, deudor, concepto, monto_total, saldo_pendiente,
                      (monto_total - saldo_pendiente) AS valor_recaudado,
                      fecha_emision, fecha_vencimiento, estado, creado_en
            """
        ),
        {
            "deudor": payload.deudor.strip(),
            "concepto": payload.concepto.strip(),
            "monto_total": payload.monto_total,
            "saldo_pendiente": payload.monto_total,
            "fecha_emision": fecha_emision_real,
            "fecha_vencimiento": payload.fecha_vencimiento,
            "usuario_id": tesorero["id"],
        },
    ).mappings().first()

    db.commit()
    return dict(
        fila,
        monto_total=float(fila["monto_total"]),
        saldo_pendiente=float(fila["saldo_pendiente"]),
        valor_recaudado=float(fila["valor_recaudado"]),
    )


@router.patch("/por-cobrar/{cuenta_id}/abono")
def abonar_cuenta_por_cobrar(
    payload: AbonoCarteraUpdate,
    cuenta_id: int = Path(gt=0),
    tesorero: dict = Depends(requerir_tesorero),  # Exclusivo del rol TESORERO
    db: Session = Depends(get_db),
):
    """Aplica un recaudo/abono a una cuenta por cobrar y actualiza saldo_pendiente y estado."""
    actual = db.execute(
        text(
            """
            SELECT id, monto_total, saldo_pendiente, estado
            FROM cuentas_por_cobrar
            WHERE id = :id
            """
        ),
        {"id": cuenta_id},
    ).mappings().first()

    if not actual:
        raise HTTPException(status_code=404, detail="Cuenta por cobrar no encontrada")

    saldo_actual = float(actual["saldo_pendiente"])
    monto_total = float(actual["monto_total"])
    abono = float(payload.monto_abono)

    if saldo_actual <= 0 or actual["estado"] == "RECAUDADA":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Esta cuenta por cobrar ya se encuentra totalmente recaudada.",
        )

    if abono > saldo_actual:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"El abono ({abono:.2f}) supera el saldo pendiente ({saldo_actual:.2f}).",
        )

    nuevo_saldo = round(saldo_actual - abono, 2)
    nuevo_estado = _calcular_estado_cobrar(nuevo_saldo, monto_total)

    fila = db.execute(
        text(
            """
            UPDATE cuentas_por_cobrar
            SET saldo_pendiente = :saldo_pendiente,
                estado = :estado
            WHERE id = :id
            RETURNING id, deudor, concepto, monto_total, saldo_pendiente,
                      (monto_total - saldo_pendiente) AS valor_recaudado,
                      fecha_emision, fecha_vencimiento, estado, creado_en
            """
        ),
        {"id": cuenta_id, "saldo_pendiente": nuevo_saldo, "estado": nuevo_estado},
    ).mappings().first()

    db.commit()
    return dict(
        fila,
        monto_total=float(fila["monto_total"]),
        saldo_pendiente=float(fila["saldo_pendiente"]),
        valor_recaudado=float(fila["valor_recaudado"]),
    )


@router.get("/por-pagar")
def listar_cuentas_por_pagar(
    estado: Optional[EstadoCuentaPagar] = Query(default=None),
    buscar: Optional[str] = Query(default=None),
    usuario_actual: dict = Depends(obtener_usuario_actual),
    db: Session = Depends(get_db),
):
    """Consulta cuentas por pagar con filtros opcionales por estado o texto."""
    condiciones = ["1=1"]
    params: dict = {}

    if estado:
        condiciones.append("cxp.estado = :estado")
        params["estado"] = estado
    if buscar and buscar.strip():
        condiciones.append(
            "(LOWER(cxp.acreedor_o_tercero) LIKE :buscar OR LOWER(cxp.concepto) LIKE :buscar)"
        )
        params["buscar"] = f"%{buscar.strip().lower()}%"

    where_sql = " AND ".join(condiciones)

    filas = db.execute(
        text(
            f"""
            SELECT cxp.id, cxp.acreedor_o_tercero, cxp.concepto,
                   cxp.monto_total, cxp.saldo_pendiente,
                   (cxp.monto_total - cxp.saldo_pendiente) AS valor_pagado,
                   cxp.fecha_emision, cxp.fecha_vencimiento,
                   cxp.estado, cxp.creado_en,
                   u.nombre_completo AS registrado_por
            FROM cuentas_por_pagar cxp
            JOIN usuarios u ON u.id = cxp.registrado_por_id
            WHERE {where_sql}
            ORDER BY cxp.fecha_vencimiento ASC, cxp.id DESC
            """
        ),
        params,
    ).mappings().all()

    items = [
        dict(
            f,
            monto_total=float(f["monto_total"]),
            saldo_pendiente=float(f["saldo_pendiente"]),
            valor_pagado=float(f["valor_pagado"]),
        )
        for f in filas
    ]

    totales = _obtener_totales_cartera(db)
    return {**totales, "items": items}


@router.post("/por-pagar", status_code=status.HTTP_201_CREATED)
def crear_cuenta_por_pagar(
    payload: CuentaPorPagarCreate,
    tesorero: dict = Depends(requerir_tesorero),  # Exclusivo del rol TESORERO
    db: Session = Depends(get_db),
):
    """Registra una cuenta por pagar iniciando con saldo_pendiente igual a monto_total."""
    fecha_emision_real = payload.fecha_emision or date.today()
    if payload.fecha_vencimiento < fecha_emision_real:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="La fecha de vencimiento no puede ser anterior a la fecha de emisión.",
        )

    fila = db.execute(
        text(
            """
            INSERT INTO cuentas_por_pagar
                (acreedor_o_tercero, concepto, monto_total, saldo_pendiente,
                 fecha_emision, fecha_vencimiento, estado, registrado_por_id)
            VALUES
                (:acreedor_o_tercero, :concepto, :monto_total, :saldo_pendiente,
                 :fecha_emision, :fecha_vencimiento, 'PENDIENTE', :usuario_id)
            RETURNING id, acreedor_o_tercero, concepto, monto_total, saldo_pendiente,
                      (monto_total - saldo_pendiente) AS valor_pagado,
                      fecha_emision, fecha_vencimiento, estado, creado_en
            """
        ),
        {
            "acreedor_o_tercero": payload.acreedor_o_tercero.strip(),
            "concepto": payload.concepto.strip(),
            "monto_total": payload.monto_total,
            "saldo_pendiente": payload.monto_total,
            "fecha_emision": fecha_emision_real,
            "fecha_vencimiento": payload.fecha_vencimiento,
            "usuario_id": tesorero["id"],
        },
    ).mappings().first()

    db.commit()
    return dict(
        fila,
        monto_total=float(fila["monto_total"]),
        saldo_pendiente=float(fila["saldo_pendiente"]),
        valor_pagado=float(fila["valor_pagado"]),
    )


@router.patch("/por-pagar/{cuenta_id}/abono")
def abonar_cuenta_por_pagar(
    payload: AbonoCarteraUpdate,
    cuenta_id: int = Path(gt=0),
    tesorero: dict = Depends(requerir_tesorero),  # Exclusivo del rol TESORERO
    db: Session = Depends(get_db),
):
    """Aplica un pago/abono a una cuenta por pagar y actualiza saldo_pendiente y estado."""
    actual = db.execute(
        text(
            """
            SELECT id, monto_total, saldo_pendiente, estado
            FROM cuentas_por_pagar
            WHERE id = :id
            """
        ),
        {"id": cuenta_id},
    ).mappings().first()

    if not actual:
        raise HTTPException(status_code=404, detail="Cuenta por pagar no encontrada")

    saldo_actual = float(actual["saldo_pendiente"])
    monto_total = float(actual["monto_total"])
    abono = float(payload.monto_abono)

    if saldo_actual <= 0 or actual["estado"] == "PAGADA":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Esta cuenta por pagar ya se encuentra totalmente pagada.",
        )

    if abono > saldo_actual:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"El abono ({abono:.2f}) supera el saldo pendiente ({saldo_actual:.2f}).",
        )

    nuevo_saldo = round(saldo_actual - abono, 2)
    nuevo_estado = _calcular_estado_pagar(nuevo_saldo, monto_total)

    fila = db.execute(
        text(
            """
            UPDATE cuentas_por_pagar
            SET saldo_pendiente = :saldo_pendiente,
                estado = :estado
            WHERE id = :id
            RETURNING id, acreedor_o_tercero, concepto, monto_total, saldo_pendiente,
                      (monto_total - saldo_pendiente) AS valor_pagado,
                      fecha_emision, fecha_vencimiento, estado, creado_en
            """
        ),
        {"id": cuenta_id, "saldo_pendiente": nuevo_saldo, "estado": nuevo_estado},
    ).mappings().first()

    db.commit()
    return dict(
        fila,
        monto_total=float(fila["monto_total"]),
        saldo_pendiente=float(fila["saldo_pendiente"]),
        valor_pagado=float(fila["valor_pagado"]),
    )