from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_name: str = "Sistema Financiero Betania"
    database_url: str = ""
    secret_key: str = "clave_temporal_desarrollo_betania_2026"
    access_token_expire_minutes: int = 480
    
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")


settings = Settings()