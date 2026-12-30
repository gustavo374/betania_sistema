from datetime import date
from typing import Literal, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.orm import Session
from app.database import get_db
from app.security import obtener_usuario_actual, requerir_tesorero

router = APIRouter(prefix="/movimientos", tags=["Ingresos y Gastos"])


# Categorías y subcategorías alineadas con el esquema PostgreSQL y el documento del proyecto
CategoriaIngreso = Literal[
    "DIEZMOS",
    "OFRENDAS",
    "DONACIONES",
    "ACTIVIDADES_ESPECIALES",
    "OTROS_INGRESOS",
]

ClasificacionGasto = Literal["FIJO", "VARIABLE"]

SubcategoriaGasto = Literal[
    "SERVICIOS_PUBLICOS",
    "ARRIENDO",
    "HONORARIOS",
    "NOMINA",
    "SEGURIDAD_SOCIAL",
    "MANTENIMIENTO",
    "EVENTOS",
    "COMPRAS_OCASIONALES",
    "AYUDAS_SOCIALES",
    "OTROS_GASTOS",
]


class IngresoCreate(BaseModel):
    fecha: date
    categoria: CategoriaIngreso
    descripcion: Optional[str] = Field(default=None, max_length=250)
    monto: float = Field(gt=0)
    


class IngresoUpdate(BaseModel):
    fecha: date
    categoria: CategoriaIngreso
    descripcion: Optional[str] = Field(default=None, max_length=250)
    monto: float = Field(gt=0)


class GastoCreate(BaseModel):
    fecha: date
    clasificacion: ClasificacionGasto
    subcategoria: SubcategoriaGasto
    descripcion: Optional[str] = Field(default=None, max_length=250)
    monto: float = Field(gt=0)
   


class GastoUpdate(BaseModel):
    fecha: date
    clasificacion: ClasificacionGasto
    subcategoria: SubcategoriaGasto
    descripcion: Optional[str] = Field(default=None, max_length=250)
    monto: float = Field(gt=0)


# ---------------- INGRESOS ----------------

@router.get("/ingresos")
def listar_ingresos(
    fecha_inicio: Optional[date] = Query(default=None),
    fecha_fin: Optional[date] = Query(default=None),
    categoria: Optional[CategoriaIngreso] = Query(default=None),
    usuario_actual: dict = Depends(obtener_usuario_actual),
    db: Session = Depends(get_db),
):
    """Consulta ingresos con filtros opcionales de rango de fechas y categoría."""
    condiciones = ["1=1"]
    params: dict = {}

    if fecha_inicio:
        condiciones.append("i.fecha >= :fecha_inicio")
        params["fecha_inicio"] = fecha_inicio
    if fecha_fin:
        condiciones.append("i.fecha <= :fecha_fin")
        params["fecha_fin"] = fecha_fin
    if categoria:
        condiciones.append("i.categoria = :categoria")
        params["categoria"] = categoria

    where_sql = " AND ".join(condiciones)

    filas = db.execute(
        text(
            f"""
            SELECT i.id, i.fecha, i.categoria, i.descripcion, i.monto,
                   u.nombre_completo AS registrado_por
            FROM ingresos i
            JOIN usuarios u ON u.id = i.registrado_por_id
            WHERE {where_sql}
            ORDER BY i.fecha DESC, i.id DESC
            """
        ),
        params,
    ).mappings().all()

    items = [dict(f, monto=float(f["monto"])) for f in filas]
    total = sum(item["monto"] for item in items)
    return {"total": total, "items": items}


@router.post("/ingresos", status_code=status.HTTP_201_CREATED)
def crear_ingreso(
    payload: IngresoCreate,
    tesorero: dict = Depends(requerir_tesorero),
    db: Session = Depends(get_db),
):
    """Registra un nuevo ingreso (exclusivo para TESORERO)."""
    fila = db.execute(
        text(
            """
            INSERT INTO ingresos (fecha, categoria, descripcion, monto, registrado_por_id)
            VALUES (:fecha, :categoria, :descripcion, :monto, :usuario_id)
            RETURNING id, fecha, categoria, descripcion, monto
            """
        ),
        {
            "fecha": payload.fecha,
            "categoria": payload.categoria,
            "descripcion": payload.descripcion,
            "monto": payload.monto,
            "usuario_id": tesorero["id"],
        },
    ).mappings().first()
    db.commit()
    return dict(fila, monto=float(fila["monto"]))


@router.put("/ingresos/{ingreso_id}")
def actualizar_ingreso(
    ingreso_id: int,
    payload: IngresoUpdate,
    tesorero: dict = Depends(requerir_tesorero),
    db: Session = Depends(get_db),
):
    """Modifica un ingreso existente (exclusivo para TESORERO)."""
    fila = db.execute(
        text(
            """
            UPDATE ingresos
            SET fecha = :fecha,
                categoria = :categoria,
                descripcion = :descripcion,
                monto = :monto
            WHERE id = :id
            RETURNING id, fecha, categoria, descripcion, monto
            """
        ),
        {
            "id": ingreso_id,
            "fecha": payload.fecha,
            "categoria": payload.categoria,
            "descripcion": payload.descripcion,
            "monto": payload.monto,
        },
    ).mappings().first()

    if not fila:
        raise HTTPException(status_code=404, detail="Ingreso no encontrado")

    db.commit()
    return dict(fila, monto=float(fila["monto"]))


@router.delete("/ingresos/{ingreso_id}")
def eliminar_ingreso(
    ingreso_id: int,
    tesorero: dict = Depends(requerir_tesorero),
    db: Session = Depends(get_db),
):
    """Elimina un ingreso existente (exclusivo para TESORERO)."""
    eliminado = db.execute(
        text("DELETE FROM ingresos WHERE id = :id RETURNING id"),
        {"id": ingreso_id},
    ).first()

    if not eliminado:
        raise HTTPException(status_code=404, detail="Ingreso no encontrado")

    db.commit()
    return {"eliminado": True, "id": ingreso_id}


# ---------------- GASTOS ----------------

@router.get("/gastos")
def listar_gastos(
    fecha_inicio: Optional[date] = Query(default=None),
    fecha_fin: Optional[date] = Query(default=None),
    clasificacion: Optional[ClasificacionGasto] = Query(default=None),
    subcategoria: Optional[SubcategoriaGasto] = Query(default=None),
    usuario_actual: dict = Depends(obtener_usuario_actual),
    db: Session = Depends(get_db),
):
    """Consulta gastos fijos y variables con filtros opcionales."""
    condiciones = ["1=1"]
    params: dict = {}

    if fecha_inicio:
        condiciones.append("g.fecha >= :fecha_inicio")
        params["fecha_inicio"] = fecha_inicio
    if fecha_fin:
        condiciones.append("g.fecha <= :fecha_fin")
        params["fecha_fin"] = fecha_fin
    if clasificacion:
        condiciones.append("g.clasificacion = :clasificacion")
        params["clasificacion"] = clasificacion
    if subcategoria:
        condiciones.append("g.subcategoria = :subcategoria")
        params["subcategoria"] = subcategoria

    where_sql = " AND ".join(condiciones)

    filas = db.execute(
        text(
            f"""
            SELECT g.id, g.fecha, g.clasificacion, g.subcategoria,
                   g.descripcion, g.monto, u.nombre_completo AS registrado_por
            FROM gastos g
            JOIN usuarios u ON u.id = g.registrado_por_id
            WHERE {where_sql}
            ORDER BY g.fecha DESC, g.id DESC
            """
        ),
        params,
    ).mappings().all()

    items = [dict(f, monto=float(f["monto"])) for f in filas]
    total = sum(item["monto"] for item in items)
    return {"total": total, "items": items}


@router.post("/gastos", status_code=status.HTTP_201_CREATED)
def crear_gasto(
    payload: GastoCreate,
    tesorero: dict = Depends(requerir_tesorero),
    db: Session = Depends(get_db),
):
    """Registra un nuevo gasto fijo o variable (exclusivo para TESORERO)."""
    fila = db.execute(
        text(
            """
            INSERT INTO gastos (fecha, clasificacion, subcategoria, descripcion, monto, registrado_por_id)
            VALUES (:fecha, :clasificacion, :subcategoria, :descripcion, :monto, :usuario_id)
            RETURNING id, fecha, clasificacion, subcategoria, descripcion, monto
            """
        ),
        {
            "fecha": payload.fecha,
            "clasificacion": payload.clasificacion,
            "subcategoria": payload.subcategoria,
            "descripcion": payload.descripcion,
            "monto": payload.monto,
            "usuario_id": tesorero["id"],
        },
    ).mappings().first()
    db.commit()
    return dict(fila, monto=float(fila["monto"]))


@router.put("/gastos/{gasto_id}")
def actualizar_gasto(
    gasto_id: int,
    payload: GastoUpdate,
    tesorero: dict = Depends(requerir_tesorero),
    db: Session = Depends(get_db),
):
    """Modifica un gasto existente (exclusivo para TESORERO)."""
    fila = db.execute(
        text(
            """
            UPDATE gastos
            SET fecha = :fecha,
                clasificacion = :clasificacion,
                subcategoria = :subcategoria,
                descripcion = :descripcion,
                monto = :monto
            WHERE id = :id
            RETURNING id, fecha, clasificacion, subcategoria, descripcion, monto
            """
        ),
        {
            "id": gasto_id,
            "fecha": payload.fecha,
            "clasificacion": payload.clasificacion,
            "subcategoria": payload.subcategoria,
            "descripcion": payload.descripcion,
            "monto": payload.monto,
        },
    ).mappings().first()

    if not fila:
        raise HTTPException(status_code=404, detail="Gasto no encontrado")

    db.commit()
    return dict(fila, monto=float(fila["monto"]))


@router.delete("/gastos/{gasto_id}")
def eliminar_gasto(
    gasto_id: int,
    tesorero: dict = Depends(requerir_tesorero),
    db: Session = Depends(get_db),
):
    """Elimina un gasto existente (exclusivo para TESORERO)."""
    eliminado = db.execute(
        text("DELETE FROM gastos WHERE id = :id RETURNING id"),
        {"id": gasto_id},
    ).first()

    if not eliminado:
        raise HTTPException(status_code=404, detail="Gasto no encontrado")

    db.commit()
    return {"eliminado": True, "id": gasto_id}
