from datetime import date
from typing import Literal, Optional
from fastapi import APIRouter, Depends, HTTPException, Path, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.orm import Session
from app.database import get_db
from app.security import obtener_usuario_actual, requerir_tesorero

router = APIRouter(prefix="/cuentas-bancarias", tags=["Cuentas Bancarias"])

TipoCuentaBancaria = Literal["AHORROS", "CORRIENTE"]
TipoMovimientoBancario = Literal["CREDITO", "DEBITO"]


class CuentaBancariaCreate(BaseModel):
    banco: str = Field(min_length=2, max_length=120)
    tipo_cuenta: TipoCuentaBancaria = "AHORROS"
    numero_cuenta: str = Field(min_length=3, max_length=60)
    saldo_inicial: float = Field(ge=0, default=0)


class MovimientoBancarioCreate(BaseModel):
    cuenta_id: int = Field(gt=0)
    fecha: date
    tipo: TipoMovimientoBancario
    referencia: Optional[str] = Field(default=None, max_length=100)
    descripcion: str = Field(min_length=2, max_length=250)
    monto: float = Field(gt=0)
    conciliado: bool = False


class ConciliacionUpdate(BaseModel):
    conciliado: bool


def _obtener_saldo_total_bancos(db: Session) -> float:
    """Suma el saldo actual de todas las cuentas bancarias registradas."""
    total = db.execute(
        text("SELECT COALESCE(SUM(saldo_actual), 0) FROM cuentas_bancarias")
    ).scalar()
    return float(total or 0)


@router.get("")
def listar_cuentas_bancarias(
    usuario_actual: dict = Depends(obtener_usuario_actual),
    db: Session = Depends(get_db),
):
    """Lista las cuentas bancarias registradas y el saldo consolidado en bancos."""
    filas = db.execute(
        text(
            """
            SELECT id, banco, tipo_cuenta, numero_cuenta, saldo_actual, fecha_actualizacion
            FROM cuentas_bancarias
            ORDER BY id ASC
            """
        )
    ).mappings().all()

    cuentas = [dict(f, saldo_actual=float(f["saldo_actual"])) for f in filas]
    return {
        "saldo_total": _obtener_saldo_total_bancos(db),
        "cuentas": cuentas,
    }


@router.post("", status_code=status.HTTP_201_CREATED)
def crear_cuenta_bancaria(
    payload: CuentaBancariaCreate,
    tesorero: dict = Depends(requerir_tesorero),
    db: Session = Depends(get_db),
):
    """Registra una nueva cuenta bancaria con su saldo inicial en PostgreSQL."""
    fila = db.execute(
        text(
            """
            INSERT INTO cuentas_bancarias
                (banco, numero_cuenta, tipo_cuenta, saldo_actual, fecha_actualizacion, creado_por_id)
            VALUES
                (:banco, :numero_cuenta, :tipo_cuenta, :saldo_inicial, NOW(), :creado_por_id)
            RETURNING id, banco, numero_cuenta, tipo_cuenta, saldo_actual, fecha_actualizacion, creado_por_id
            """
        ),
        {
            "banco": payload.banco.strip(),
            "numero_cuenta": payload.numero_cuenta.strip(),
            "tipo_cuenta": payload.tipo_cuenta,
            "saldo_inicial": payload.saldo_inicial,
            "creado_por_id": tesorero["id"],
        },
    ).mappings().first()

    db.commit()
    return dict(fila, saldo_actual=float(fila["saldo_actual"]))


@router.get("/movimientos")
def listar_movimientos_bancarios(
    cuenta_id: Optional[int] = Query(default=None),
    fecha_inicio: Optional[date] = Query(default=None),
    fecha_fin: Optional[date] = Query(default=None),
    tipo: Optional[TipoMovimientoBancario] = Query(default=None),
    conciliado: Optional[bool] = Query(default=None),
    usuario_actual: dict = Depends(obtener_usuario_actual),
    db: Session = Depends(get_db),
):
    """Consulta el historial de movimientos bancarios con filtros opcionales."""
    condiciones = ["1=1"]
    params: dict = {}

    if cuenta_id:
        condiciones.append("mb.cuenta_id = :cuenta_id")
        params["cuenta_id"] = cuenta_id
    if fecha_inicio:
        condiciones.append("mb.fecha >= :fecha_inicio")
        params["fecha_inicio"] = fecha_inicio
    if fecha_fin:
        condiciones.append("mb.fecha <= :fecha_fin")
        params["fecha_fin"] = fecha_fin
    if tipo:
        condiciones.append("mb.tipo = :tipo")
        params["tipo"] = tipo
    if conciliado is not None:
        condiciones.append("mb.conciliado = :conciliado")
        params["conciliado"] = conciliado

    where_sql = " AND ".join(condiciones)

    filas = db.execute(
        text(
            f"""
            SELECT mb.id, mb.cuenta_id, cb.banco, cb.numero_cuenta,
                   mb.fecha, mb.tipo, mb.referencia, mb.descripcion,
                   mb.monto, mb.conciliado, mb.fecha_conciliacion, mb.creado_en,
                   u.nombre_completo AS registrado_por
            FROM movimientos_bancarios mb
            JOIN cuentas_bancarias cb ON cb.id = mb.cuenta_id
            JOIN usuarios u ON u.id = mb.registrado_por_id
            WHERE {where_sql}
            ORDER BY mb.fecha DESC, mb.id DESC
            """
        ),
        params,
    ).mappings().all()

    items = [
        dict(
            f,
            monto=float(f["monto"]),
            conciliado=bool(f["conciliado"]),
        )
        for f in filas
    ]

    return {
        "saldo_total": _obtener_saldo_total_bancos(db),
        "items": items,
    }


@router.post("/movimientos", status_code=status.HTTP_201_CREATED)
def registrar_movimiento_bancario(
    payload: MovimientoBancarioCreate,
    tesorero: dict = Depends(requerir_tesorero),
    db: Session = Depends(get_db),
):
    """Registra un movimiento CREDITO o DEBITO y actualiza el saldo de la cuenta."""
    cuenta = db.execute(
        text("SELECT id, saldo_actual FROM cuentas_bancarias WHERE id = :id"),
        {"id": payload.cuenta_id},
    ).mappings().first()

    if not cuenta:
        raise HTTPException(status_code=404, detail="Cuenta bancaria no encontrada")

    saldo_anterior = float(cuenta["saldo_actual"])

    if payload.tipo == "CREDITO":
        nuevo_saldo = saldo_anterior + float(payload.monto)
    else:
        if float(payload.monto) > saldo_anterior:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Saldo insuficiente en la cuenta. Saldo disponible: {saldo_anterior:.2f}",
            )
        nuevo_saldo = saldo_anterior - float(payload.monto)

    db.execute(
        text(
            """
            UPDATE cuentas_bancarias
            SET saldo_actual = :nuevo_saldo, fecha_actualizacion = NOW()
            WHERE id = :cuenta_id
            """
        ),
        {"nuevo_saldo": nuevo_saldo, "cuenta_id": payload.cuenta_id},
    )

    fila = db.execute(
        text(
            """
            INSERT INTO movimientos_bancarios
                (cuenta_id, fecha, tipo, referencia, descripcion, monto,
                 conciliado, fecha_conciliacion, registrado_por_id, creado_en)
            VALUES
                (:cuenta_id, :fecha, :tipo, :referencia, :descripcion, :monto,
                 :conciliado, CASE WHEN :conciliado THEN CURRENT_DATE ELSE NULL END,
                 :usuario_id, NOW())
            RETURNING id, cuenta_id, fecha, tipo, referencia, descripcion, monto,
                      conciliado, fecha_conciliacion, registrado_por_id, creado_en
            """
        ),
        {
            "cuenta_id": payload.cuenta_id,
            "fecha": payload.fecha,
            "tipo": payload.tipo,
            "referencia": payload.referencia.strip() if payload.referencia else None,
            "descripcion": payload.descripcion.strip(),
            "monto": payload.monto,
            "conciliado": payload.conciliado,
            "usuario_id": tesorero["id"],
        },
    ).mappings().first()

    db.commit()
    return dict(
        fila,
        monto=float(fila["monto"]),
        conciliado=bool(fila["conciliado"]),
        saldo_actual_cuenta=nuevo_saldo,
    )


@router.patch("/movimientos/{movimiento_id}/conciliacion")
def actualizar_conciliacion_movimiento(
    payload: ConciliacionUpdate,
    movimiento_id: int = Path(gt=0),
    tesorero: dict = Depends(requerir_tesorero),
    db: Session = Depends(get_db),
):
    """Marca o desmarca un movimiento bancario como conciliado y actualiza fecha_conciliacion."""
    fila = db.execute(
        text(
            """
            UPDATE movimientos_bancarios
            SET conciliado = :conciliado,
                fecha_conciliacion = CASE WHEN :conciliado THEN CURRENT_DATE ELSE NULL END
            WHERE id = :id
            RETURNING id, conciliado, fecha_conciliacion
            """
        ),
        {"id": movimiento_id, "conciliado": payload.conciliado},
    ).mappings().first()

    if not fila:
        raise HTTPException(status_code=404, detail="Movimiento bancario no encontrado")

    db.commit()
    return {
        "id": fila["id"],
        "conciliado": bool(fila["conciliado"]),
        "fecha_conciliacion": fila["fecha_conciliacion"],
    }