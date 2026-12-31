from fastapi import FastAPI, Depends, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.orm import Session
from sqlalchemy import text
from app.config import settings
from app.database import get_db, verificar_conexion_db
from app.auth_router import router as auth_router
from app.resumen_router import router as resumen_router
from app.ingresos_gastos.gestion_ingresos_gastos import router as gestion_ingresos_gastos
from app.caja_menor.gestion_caja_menor import router as caja_menor_router
from app.cuentas_bancarias.gestion_cuentas_bancarias import router as cuentas_bancarias_router
from app.inversiones.gestion_inversiones import router as inversiones_router
from app.cartera.gestion_cartera import router as cartera_router
from app.reportes.gestion_reportes import router as reportes_router
from app.usuarios.gestion_usuarios import router as usuarios_router


app = FastAPI(
    title=settings.app_name,
    description="API central para la gestión y consulta financiera de la Iglesia Presbiteriana Betania",
    version="0.2.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # En producción se restringe al dominio del sitio web
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth_router)
app.include_router(resumen_router)
app.include_router(gestion_ingresos_gastos)
app.include_router(caja_menor_router)
app.include_router(cuentas_bancarias_router)
app.include_router(inversiones_router)
app.include_router(cartera_router)
app.include_router(reportes_router)
app.include_router(usuarios_router)

@app.get("/")
def inicio():
    return {
        "sistema": settings.app_name,
        "estado": "activo",
        "mensaje": "API lista para conectar sitio web, escritorio y móvil",
    }


@app.get("/health/db")
def estado_base_datos(db: Session = Depends(get_db)):
    try:
        verificar_conexion_db()
        conteo_usuarios = db.execute(text("SELECT COUNT(*) FROM usuarios")).scalar()
        return {
            "base_datos": "conectada",
            "usuarios_registrados": conteo_usuarios,
        }
    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail=f"Error de conexión con PostgreSQL: {str(exc)}",
        )

