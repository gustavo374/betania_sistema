from fastapi import APIRouter, Depends
from sqlalchemy import text
from sqlalchemy.orm import Session
from app.database import get_db
from app.security import obtener_usuario_actual

# Router independiente para los indicadores del tablero principal
router = APIRouter(prefix="/resumen", tags=["Resumen General"])


@router.get("")
def obtener_resumen_general(
    usuario_actual: dict = Depends(obtener_usuario_actual),
    db: Session = Depends(get_db),
):
    """Calcula en tiempo real los 4 indicadores principales desde PostgreSQL."""

    # 1. Último saldo resultante registrado en caja menor
    caja_menor = db.execute(
        text(
            """
            SELECT COALESCE(
                (SELECT saldo_resultante FROM caja_menor_movimientos ORDER BY id DESC LIMIT 1),
                0
            )
            """
        )
    ).scalar()

    # 2. Suma de saldos actuales de todas las cuentas bancarias
    saldo_bancos = db.execute(
        text("SELECT COALESCE(SUM(saldo_actual), 0) FROM cuentas_bancarias")
    ).scalar()

    # 3. Capital invertido + rentabilidad generada en inversiones vigentes
    inversiones_vigentes = db.execute(
        text(
            """
            SELECT COALESCE(SUM(valor_invertido + rentabilidad_generada), 0)
            FROM inversiones
            WHERE estado = 'VIGENTE'
            """
        )
    ).scalar()

    # 4. Resultado acumulado: total ingresos menos total gastos
    total_ingresos = db.execute(
        text("SELECT COALESCE(SUM(monto), 0) FROM ingresos")
    ).scalar()
    total_gastos = db.execute(
        text("SELECT COALESCE(SUM(monto), 0) FROM gastos")
    ).scalar()
    resultado_periodo = float(total_ingresos) - float(total_gastos)

    return {
        "caja_menor_disponible": float(caja_menor),
        "saldo_bancos": float(saldo_bancos),
        "inversiones_vigentes": float(inversiones_vigentes),
        "resultado_periodo": resultado_periodo,
        "detalle_resultado": {
            "total_ingresos": float(total_ingresos),
            "total_gastos": float(total_gastos),
        },
    }