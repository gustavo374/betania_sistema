codigo generado por gemini para el proyecto de la iglesia

-- ============================================================================
-- SISTEMA FINANCIERO Y CONTABLE - IGLESIA PRESBITERIANA BETANIA
-- Motor: PostgreSQL
-- ============================================================================

-- Opcional: crear base de datos (ejecutar conectado a 'postgres' si aún no existe)
-- CREATE DATABASE betania_finanzas WITH ENCODING 'UTF8';

-- Limpieza previa para pruebas limpias en desarrollo
DROP TABLE IF EXISTS movimientos_bancarios CASCADE;
DROP TABLE IF EXISTS cuentas_bancarias CASCADE;
DROP TABLE IF EXISTS caja_menor_movimientos CASCADE;
DROP TABLE IF EXISTS inversiones CASCADE;
DROP TABLE IF EXISTS cuentas_por_cobrar CASCADE;
DROP TABLE IF EXISTS cuentas_por_pagar CASCADE;
DROP TABLE IF EXISTS ingresos CASCADE;
DROP TABLE IF EXISTS gastos CASCADE;
DROP TABLE IF EXISTS usuarios CASCADE;

-- 1. Usuarios y roles (TESORERO: escritura/edición/eliminación; PASTOR y CONSISTORIO: consulta)
CREATE TABLE usuarios (
    id SERIAL PRIMARY KEY,
    nombre_completo VARCHAR(150) NOT NULL,
    usuario VARCHAR(80) NOT NULL UNIQUE,
    correo VARCHAR(150) UNIQUE,
    password_hash TEXT NOT NULL,
    rol VARCHAR(20) NOT NULL CHECK (rol IN ('TESORERO', 'PASTOR', 'CONSISTORIO')),
    activo BOOLEAN NOT NULL DEFAULT TRUE,
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 2. Caja menor
CREATE TABLE caja_menor_movimientos (
    id SERIAL PRIMARY KEY,
    fecha DATE NOT NULL DEFAULT CURRENT_DATE,
    tipo VARCHAR(10) NOT NULL CHECK (tipo IN ('INGRESO', 'GASTO')),
    concepto VARCHAR(200) NOT NULL,
    monto NUMERIC(14, 2) NOT NULL CHECK (monto > 0),
    saldo_resultante NUMERIC(14, 2) NOT NULL,
    observaciones TEXT,
    registrado_por_id INTEGER NOT NULL REFERENCES usuarios(id),
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 3. Cuentas bancarias
CREATE TABLE cuentas_bancarias (
    id SERIAL PRIMARY KEY,
    banco VARCHAR(120) NOT NULL,
    numero_cuenta VARCHAR(50) NOT NULL UNIQUE,
    tipo_cuenta VARCHAR(40) NOT NULL CHECK (tipo_cuenta IN ('AHORROS', 'CORRIENTE')),
    saldo_actual NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    fecha_actualizacion TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    creado_por_id INTEGER NOT NULL REFERENCES usuarios(id)
);

-- 4. Movimientos bancarios y conciliación
CREATE TABLE movimientos_bancarios (
    id SERIAL PRIMARY KEY,
    cuenta_id INTEGER NOT NULL REFERENCES cuentas_bancarias(id) ON DELETE CASCADE,
    fecha DATE NOT NULL,
    tipo VARCHAR(10) NOT NULL CHECK (tipo IN ('CREDITO', 'DEBITO')),
    referencia VARCHAR(80),
    descripcion VARCHAR(250) NOT NULL,
    monto NUMERIC(14, 2) NOT NULL CHECK (monto > 0),
    conciliado BOOLEAN NOT NULL DEFAULT FALSE,
    fecha_conciliacion DATE,
    registrado_por_id INTEGER NOT NULL REFERENCES usuarios(id),
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 5. Inversiones
CREATE TABLE inversiones (
    id SERIAL PRIMARY KEY,
    entidad_o_instrumento VARCHAR(150) NOT NULL,
    valor_invertido NUMERIC(14, 2) NOT NULL CHECK (valor_invertido > 0),
    rentabilidad_generada NUMERIC(14, 2) NOT NULL DEFAULT 0.00 CHECK (rentabilidad_generada >= 0),
    tasa_porcentaje NUMERIC(6, 2),
    fecha_inicio DATE NOT NULL,
    fecha_vencimiento DATE NOT NULL,
    estado VARCHAR(15) NOT NULL DEFAULT 'VIGENTE' CHECK (estado IN ('VIGENTE', 'REDIMIDA', 'VENCIDA')),
    observaciones TEXT,
    registrado_por_id INTEGER NOT NULL REFERENCES usuarios(id),
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_fechas_inversion CHECK (fecha_vencimiento >= fecha_inicio)
);

-- 6. Cuentas por cobrar
CREATE TABLE cuentas_por_cobrar (
    id SERIAL PRIMARY KEY,
    deudor VARCHAR(150) NOT NULL,
    concepto VARCHAR(220) NOT NULL,
    monto_total NUMERIC(14, 2) NOT NULL CHECK (monto_total > 0),
    saldo_pendiente NUMERIC(14, 2) NOT NULL CHECK (saldo_pendiente >= 0 AND saldo_pendiente <= monto_total),
    fecha_emision DATE NOT NULL DEFAULT CURRENT_DATE,
    fecha_vencimiento DATE NOT NULL,
    estado VARCHAR(15) NOT NULL DEFAULT 'PENDIENTE' CHECK (estado IN ('PENDIENTE', 'PARCIAL', 'RECAUDADA')),
    registrado_por_id INTEGER NOT NULL REFERENCES usuarios(id),
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 7. Cuentas por pagar
CREATE TABLE cuentas_por_pagar (
    id SERIAL PRIMARY KEY,
    acreedor_o_tercero VARCHAR(150) NOT NULL,
    concepto VARCHAR(220) NOT NULL,
    monto_total NUMERIC(14, 2) NOT NULL CHECK (monto_total > 0),
    saldo_pendiente NUMERIC(14, 2) NOT NULL CHECK (saldo_pendiente >= 0 AND saldo_pendiente <= monto_total),
    fecha_emision DATE NOT NULL DEFAULT CURRENT_DATE,
    fecha_vencimiento DATE NOT NULL,
    estado VARCHAR(15) NOT NULL DEFAULT 'PENDIENTE' CHECK (estado IN ('PENDIENTE', 'PARCIAL', 'PAGADA')),
    registrado_por_id INTEGER NOT NULL REFERENCES usuarios(id),
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 8. Ingresos
CREATE TABLE ingresos (
    id SERIAL PRIMARY KEY,
    fecha DATE NOT NULL,
    categoria VARCHAR(30) NOT NULL CHECK (
        categoria IN ('DIEZMOS', 'OFRENDAS', 'DONACIONES', 'ACTIVIDADES_ESPECIALES', 'OTROS_INGRESOS')
    ),
    descripcion VARCHAR(250),
    monto NUMERIC(14, 2) NOT NULL CHECK (monto > 0),
    registrado_por_id INTEGER NOT NULL REFERENCES usuarios(id),
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 9. Gastos (Fijos y Variables)
CREATE TABLE gastos (
    id SERIAL PRIMARY KEY,
    fecha DATE NOT NULL,
    clasificacion VARCHAR(15) NOT NULL CHECK (clasificacion IN ('FIJO', 'VARIABLE')),
    subcategoria VARCHAR(30) NOT NULL CHECK (
        subcategoria IN (
            'SERVICIOS_PUBLICOS',
            'ARRIENDO',
            'HONORARIOS',
            'NOMINA',
            'SEGURIDAD_SOCIAL',
            'MANTENIMIENTO',
            'EVENTOS',
            'COMPRAS_OCASIONALES',
            'AYUDAS_SOCIALES',
            'OTROS_GASTOS'
        )
    ),
    descripcion VARCHAR(250),
    monto NUMERIC(14, 2) NOT NULL CHECK (monto > 0),
    registrado_por_id INTEGER NOT NULL REFERENCES usuarios(id),
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Índices para acelerar consultas por fecha, estado y categoría
CREATE INDEX idx_caja_menor_fecha ON caja_menor_movimientos(fecha);
CREATE INDEX idx_mov_bancarios_cuenta_fecha ON movimientos_bancarios(cuenta_id, fecha);
CREATE INDEX idx_inversiones_estado ON inversiones(estado, fecha_vencimiento);
CREATE INDEX idx_cxc_estado_venc ON cuentas_por_cobrar(estado, fecha_vencimiento);
CREATE INDEX idx_cxp_estado_venc ON cuentas_por_pagar(estado, fecha_vencimiento);
CREATE INDEX idx_ingresos_fecha_cat ON ingresos(fecha, categoria);
CREATE INDEX idx_gastos_fecha_clas ON gastos(fecha, clasificacion, subcategoria);

-- Datos semilla iniciales (contraseñas de ejemplo: luego reemplázalas por hash seguro desde la app)
INSERT INTO usuarios (nombre_completo, usuario, correo, password_hash, rol) VALUES
('Tesorero Betania', 'tesorero', 'tesoreria@betania.org', 'CAMBIAR_POR_HASH_BCRYPT', 'TESORERO'),
('Pastor Betania', 'pastor', 'pastor@betania.org', 'CAMBIAR_POR_HASH_BCRYPT', 'PASTOR'),
('Miembro Consistorio', 'consistorio', 'consistorio@betania.org', 'CAMBIAR_POR_HASH_BCRYPT', 'CONSISTORIO');

INSERT INTO cuentas_bancarias (banco, numero_cuenta, tipo_cuenta, saldo_actual, creado_por_id) VALUES
('Banco Principal', '001-123456-01', 'AHORROS', 0.00, 1);

INSERT INTO caja_menor_movimientos (fecha, tipo, concepto, monto, saldo_resultante, observaciones, registrado_por_id) VALUES
(CURRENT_DATE, 'INGRESO', 'Apertura fondo de caja menor', 200000.00, 200000.00, 'Saldo inicial aprobado', 1);
```[cite: 1]

---

### Cómo probar este paso ahora mismo

1. Crea la base de datos `betania_finanzas` en PostgreSQL y ejecuta este archivo `schema.sql`.
2. Verifica con una consulta rápida que las **9 tablas** y los **3 usuarios de prueba** (`tesorero`, `pastor`, `consistorio`) quedaron creados sin errores[cite: 1].

Cuando lo tengas ejecutado, dime si todo corrió bien y pasamos al **Paso 2: estructura de carpetas en VS Code y primer código de FastAPI (conexión a PostgreSQL + autenticación por rol)**.