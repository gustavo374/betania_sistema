from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker, declarative_base
from app.config import settings

if not settings.database_url:
    raise RuntimeError("Falta configurar DATABASE_URL en el archivo backend/.env")

engine = create_engine(
    settings.database_url,
    pool_pre_ping=True,  # Verifica que la conexión siga viva antes de usarla
)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def verificar_conexion_db() -> bool:
    with engine.connect() as conn:
        conn.execute(text("SELECT 1"))
    return True