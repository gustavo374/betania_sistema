from datetime import date
from io import BytesIO
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
from sqlalchemy import text
from sqlalchemy.orm import Session
from app.database import get_db
from app.security import obtener_usuario_actual

# Router independiente con prefijo /reportes para consolidado y exportaciones Excel/PDF
router = APIRouter(prefix="/reportes", tags=["Reportes Financieros"])


def _obtener_datos_consolidados(
    db: Session,
    fecha_inicio: Optional[date],
    fecha_fin: Optional[date],
) -> dict:
    """Reúne saldos vigentes y registros filtrados por fecha desde las tablas de PostgreSQL."""
    if fecha_inicio and fecha_fin and fecha_fin < fecha_inicio:
        raise HTTPException(
            status_code=400,
            detail="La fecha final no puede ser anterior a la fecha inicial.",
        )

    # 1. Saldos vigentes (alineados con las tablas reales del sistema)
    saldo_caja_menor = float(
        db.execute(
            text(
                """
                SELECT COALESCE(
                    (SELECT saldo_resultante FROM caja_menor_movimientos ORDER BY id DESC LIMIT 1),
                    0
                )
                """
            )
        ).scalar()
        or 0
    )

    saldo_bancos = float(
        db.execute(
            text("SELECT COALESCE(SUM(saldo_actual), 0) FROM cuentas_bancarias")
        ).scalar()
        or 0
    )

    inversiones_vigentes = float(
        db.execute(
            text(
                """
                SELECT COALESCE(SUM(valor_invertido + rentabilidad_generada), 0)
                FROM inversiones
                WHERE estado = 'VIGENTE'
                """
            )
        ).scalar()
        or 0
    )

    cartera_cobrar = float(
        db.execute(
            text("SELECT COALESCE(SUM(saldo_pendiente), 0) FROM cuentas_por_cobrar")
        ).scalar()
        or 0
    )

    cartera_pagar = float(
        db.execute(
            text("SELECT COALESCE(SUM(saldo_pendiente), 0) FROM cuentas_por_pagar")
        ).scalar()
        or 0
    )

    # 2. Filtros de rango de fechas para movimientos y registros del período
    cond_cm, params_cm = ["1=1"], {}
    cond_mb, params_mb = ["1=1"], {}
    cond_cxc, params_cxc = ["1=1"], {}
    cond_cxp, params_cxp = ["1=1"], {}

    if fecha_inicio:
        cond_cm.append("fecha >= :fi")
        cond_mb.append("mb.fecha >= :fi")
        cond_cxc.append("fecha_emision >= :fi")
        cond_cxp.append("fecha_emision >= :fi")
        params_cm["fi"] = params_mb["fi"] = params_cxc["fi"] = params_cxp["fi"] = fecha_inicio

    if fecha_fin:
        cond_cm.append("fecha <= :ff")
        cond_mb.append("mb.fecha <= :ff")
        cond_cxc.append("fecha_emision <= :ff")
        cond_cxp.append("fecha_emision <= :ff")
        params_cm["ff"] = params_mb["ff"] = params_cxc["ff"] = params_cxp["ff"] = fecha_fin

    mov_caja_menor = [
        dict(r, monto=float(r["monto"]), saldo_resultante=float(r["saldo_resultante"]))
        for r in db.execute(
            text(
                f"""
                SELECT fecha, tipo, concepto, observaciones, monto, saldo_resultante
                FROM caja_menor_movimientos
                WHERE {' AND '.join(cond_cm)}
                ORDER BY fecha DESC, id DESC
                """
            ),
            params_cm,
        ).mappings().all()
    ]

    mov_bancos = [
        dict(r, monto=float(r["monto"]), conciliado=bool(r["conciliado"]))
        for r in db.execute(
            text(
                f"""
                SELECT mb.fecha, cb.banco, cb.numero_cuenta, mb.tipo,
                       mb.referencia, mb.descripcion, mb.monto, mb.conciliado
                FROM movimientos_bancarios mb
                JOIN cuentas_bancarias cb ON cb.id = mb.cuenta_id
                WHERE {' AND '.join(cond_mb)}
                ORDER BY mb.fecha DESC, mb.id DESC
                """
            ),
            params_mb,
        ).mappings().all()
    ]

    cuentas_cobrar = [
        dict(r, monto_total=float(r["monto_total"]), saldo_pendiente=float(r["saldo_pendiente"]))
        for r in db.execute(
            text(
                f"""
                SELECT deudor, concepto, fecha_emision, fecha_vencimiento,
                       monto_total, saldo_pendiente, estado
                FROM cuentas_por_cobrar
                WHERE {' AND '.join(cond_cxc)}
                ORDER BY fecha_vencimiento ASC, id DESC
                """
            ),
            params_cxc,
        ).mappings().all()
    ]

    cuentas_pagar = [
        dict(r, monto_total=float(r["monto_total"]), saldo_pendiente=float(r["saldo_pendiente"]))
        for r in db.execute(
            text(
                f"""
                SELECT acreedor_o_tercero, concepto, fecha_emision, fecha_vencimiento,
                       monto_total, saldo_pendiente, estado
                FROM cuentas_por_pagar
                WHERE {' AND '.join(cond_cxp)}
                ORDER BY fecha_vencimiento ASC, id DESC
                """
            ),
            params_cxp,
        ).mappings().all()
    ]

    inversiones = [
        dict(
            r,
            valor_invertido=float(r["valor_invertido"]),
            rentabilidad_generada=float(r["rentabilidad_generada"]),
            valor_total=float(r["valor_total"]),
        )
        for r in db.execute(
            text(
                """
                SELECT entidad_o_instrumento, fecha_inicio, fecha_vencimiento,
                       valor_invertido, rentabilidad_generada,
                       (valor_invertido + rentabilidad_generada) AS valor_total,
                       estado
                FROM inversiones
                ORDER BY id DESC
                """
            )
        ).mappings().all()
    ]

    # Totales del período en caja menor y bancos para flujo neto de referencia
    ingresos_cm = sum(m["monto"] for m in mov_caja_menor if m["tipo"] == "INGRESO")
    gastos_cm = sum(m["monto"] for m in mov_caja_menor if m["tipo"] == "GASTO")
    creditos_bancos = sum(m["monto"] for m in mov_bancos if m["tipo"] == "CREDITO")
    debitos_bancos = sum(m["monto"] for m in mov_bancos if m["tipo"] == "DEBITO")

    liquidez_total = saldo_caja_menor + saldo_bancos + inversiones_vigentes
    posicion_neta_cartera = cartera_cobrar - cartera_pagar

    return {
        "rango": {
            "fecha_inicio": fecha_inicio.isoformat() if fecha_inicio else None,
            "fecha_fin": fecha_fin.isoformat() if fecha_fin else None,
        },
        "resumen": {
            "saldo_caja_menor": saldo_caja_menor,
            "saldo_bancos": saldo_bancos,
            "inversiones_vigentes": inversiones_vigentes,
            "liquidez_total": liquidez_total,
            "cartera_por_cobrar": cartera_cobrar,
            "cartera_por_pagar": cartera_pagar,
            "posicion_neta_cartera": posicion_neta_cartera,
            "patrimonio_operativo_estimado": liquidez_total + posicion_neta_cartera,
            "ingresos_caja_menor_periodo": ingresos_cm,
            "gastos_caja_menor_periodo": gastos_cm,
            "creditos_bancos_periodo": creditos_bancos,
            "debitos_bancos_periodo": debitos_bancos,
            "flujo_neto_periodo": (ingresos_cm + creditos_bancos) - (gastos_cm + debitos_bancos),
        },
        "movimientos_caja_menor": mov_caja_menor,
        "movimientos_bancarios": mov_bancos,
        "inversiones": inversiones,
        "cuentas_por_cobrar": cuentas_cobrar,
        "cuentas_por_pagar": cuentas_pagar,
    }


@router.get("/consolidado")
def obtener_consolidado_reporte(
    fecha_inicio: Optional[date] = Query(default=None),
    fecha_fin: Optional[date] = Query(default=None),
    usuario_actual: dict = Depends(obtener_usuario_actual),
    db: Session = Depends(get_db),
):
    """Devuelve el consolidado financiero del período para vista previa en el frontend."""
    return _obtener_datos_consolidados(db, fecha_inicio, fecha_fin)


@router.get("/exportar/excel")
def exportar_reporte_excel(
    fecha_inicio: Optional[date] = Query(default=None),
    fecha_fin: Optional[date] = Query(default=None),
    usuario_actual: dict = Depends(obtener_usuario_actual),
    db: Session = Depends(get_db),
):
    """Genera y descarga un libro Excel (.xlsx) multi-hoja con fórmulas dinámicas."""
    datos = _obtener_datos_consolidados(db, fecha_inicio, fecha_fin)
    res = datos["resumen"]

    wb = Workbook()
    header_fill = PatternFill(start_color="1F4E78", end_color="1F4E78", fill_type="solid")
    header_font = Font(color="FFFFFF", bold=True)
    bold_font = Font(bold=True)
    formato_moneda = "$ #,##0.00"

    # --- Hoja 1: Resumen Ejecutivo ---
    ws_res = wb.active
    ws_res.title = "Resumen_Ejecutivo"
    ws_res.append(["Iglesia Presbiteriana Betania - Reporte Financiero Consolidado"])
    ws_res.append(
        [
            "Período:",
            f"{fecha_inicio or 'Inicio'} a {fecha_fin or 'Actual'}",
        ]
    )
    ws_res.append([])
    ws_res.append(["Rubro", "Valor (COP)"])
    for cell in ws_res[4]:
        cell.fill = header_fill
        cell.font = header_font

    filas_resumen = [
        ("Saldo Caja Menor", res["saldo_caja_menor"]),
        ("Saldo Cuentas Bancarias", res["saldo_bancos"]),
        ("Inversiones Vigentes", res["inversiones_vigentes"]),
    ]
    for rubro, valor in filas_resumen:
        ws_res.append([rubro, valor])

    ws_res.append(["Liquidez Total", "=SUM(B5:B7)"])
    ws_res.append(["Cartera por Cobrar (Saldo Pendiente)", res["cartera_por_cobrar"]])
    ws_res.append(["Cartera por Pagar (Saldo Pendiente)", res["cartera_por_pagar"]])
    ws_res.append(["Posición Neta Cartera (CxC - CxP)", "=B9-B10"])
    ws_res.append(["Flujo Neto del Período (Caja Menor + Bancos)", res["flujo_neto_periodo"]])

    for fila_idx in (8, 11, 12):
        ws_res[f"A{fila_idx}"].font = bold_font
        ws_res[f"B{fila_idx}"].font = bold_font
    for r in range(5, 13):
        ws_res[f"B{r}"].number_format = formato_moneda

    # --- Hoja 2: Caja Menor ---
    ws_cm = wb.create_sheet("Caja_Menor")
    ws_cm.append(["Fecha", "Tipo", "Concepto", "Observaciones", "Monto", "Saldo Resultante"])
    for cell in ws_cm[1]:
        cell.fill = header_fill
        cell.font = header_font
    for m in datos["movimientos_caja_menor"]:
        ws_cm.append([str(m["fecha"]), m["tipo"], m["concepto"], m["observaciones"] or "", m["monto"], m["saldo_resultante"]])
    if len(datos["movimientos_caja_menor"]) > 0:
        fin_cm = len(datos["movimientos_caja_menor"]) + 1
        ws_cm.append(["Total Montos", "", "", "", f"=SUM(E2:E{fin_cm})", ""])
        ws_cm[f"E{fin_cm + 1}"].number_format = formato_moneda
        ws_cm[f"E{fin_cm + 1}"].font = bold_font
    for row in ws_cm.iter_rows(min_row=2, max_row=ws_cm.max_row):
        for col_idx in (5, 6):
            row[col_idx - 1].number_format = formato_moneda

    # --- Hoja 3: Movimientos Bancarios ---
    ws_mb = wb.create_sheet("Bancos")
    ws_mb.append(["Fecha", "Banco", "Cuenta", "Tipo", "Referencia", "Descripción", "Monto", "Conciliado"])
    for cell in ws_mb[1]:
        cell.fill = header_fill
        cell.font = header_font
    for m in datos["movimientos_bancarios"]:
        ws_mb.append(
            [
                str(m["fecha"]),
                m["banco"],
                m["numero_cuenta"],
                m["tipo"],
                m["referencia"] or "",
                m["descripcion"],
                m["monto"],
                "Sí" if m["conciliado"] else "No",
            ]
        )
    for row in ws_mb.iter_rows(min_row=2, max_row=ws_mb.max_row):
        row[6].number_format = formato_moneda

    # --- Hoja 4: Inversiones ---
    ws_inv = wb.create_sheet("Inversiones")
    ws_inv.append(["Entidad / Instrumento", "Inicio", "Vencimiento", "Valor Invertido", "Rentabilidad", "Valor Total", "Estado"])
    for cell in ws_inv[1]:
        cell.fill = header_fill
        cell.font = header_font
    for inv in datos["inversiones"]:
        ws_inv.append(
            [
                inv["entidad_o_instrumento"],
                str(inv["fecha_inicio"]),
                str(inv["fecha_vencimiento"]),
                inv["valor_invertido"],
                inv["rentabilidad_generada"],
                inv["valor_total"],
                inv["estado"],
            ]
        )
    for row in ws_inv.iter_rows(min_row=2, max_row=ws_inv.max_row):
        for col_idx in (4, 5, 6):
            row[col_idx - 1].number_format = formato_moneda

    # --- Hoja 5: Cartera ---
    ws_cart = wb.create_sheet("Cartera")
    ws_cart.append(["Tipo", "Tercero", "Concepto", "Emisión", "Vencimiento", "Monto Total", "Saldo Pendiente", "Estado"])
    for cell in ws_cart[1]:
        cell.fill = header_fill
        cell.font = header_font
    for c in datos["cuentas_por_cobrar"]:
        ws_cart.append(["POR COBRAR", c["deudor"], c["concepto"], str(c["fecha_emision"]), str(c["fecha_vencimiento"]), c["monto_total"], c["saldo_pendiente"], c["estado"]])
    for c in datos["cuentas_por_pagar"]:
        ws_cart.append(["POR PAGAR", c["acreedor_o_tercero"], c["concepto"], str(c["fecha_emision"]), str(c["fecha_vencimiento"]), c["monto_total"], c["saldo_pendiente"], c["estado"]])
    for row in ws_cart.iter_rows(min_row=2, max_row=ws_cart.max_row):
        for col_idx in (6, 7):
            row[col_idx - 1].number_format = formato_moneda

    # Ajuste básico de ancho de columnas en todas las hojas
    for ws in wb.worksheets:
        for col in ws.columns:
            col_letter = col[0].column_letter
            max_len = max((len(str(cell.value or "")) for cell in col), default=12)
            ws.column_dimensions[col_letter].width = min(max_len + 4, 42)
        if ws.title == "Resumen_Ejecutivo":
            ws["B4"].alignment = Alignment(horizontal="right")

    buffer = BytesIO()
    wb.save(buffer)
    buffer.seek(0)

    nombre_archivo = f"reporte_financiero_betania_{date.today().isoformat()}.xlsx"
    return StreamingResponse(
        buffer,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{nombre_archivo}"'},
    )


@router.get("/exportar/pdf")
def exportar_reporte_pdf(
    fecha_inicio: Optional[date] = Query(default=None),
    fecha_fin: Optional[date] = Query(default=None),
    usuario_actual: dict = Depends(obtener_usuario_actual),
    db: Session = Depends(get_db),
):
    """Genera y descarga un reporte ejecutivo en PDF (.pdf)."""
    datos = _obtener_datos_consolidados(db, fecha_inicio, fecha_fin)
    res = datos["resumen"]

    buffer = BytesIO()
    doc = SimpleDocTemplate(buffer, pagesize=letter, topMargin=36, bottomMargin=36)
    estilos = getSampleStyleSheet()
    elementos = [
        Paragraph("Iglesia Presbiteriana Betania", estilos["Title"]),
        Paragraph(
            f"Reporte Financiero Consolidado — Período: {fecha_inicio or 'Inicio'} a {fecha_fin or 'Actual'}",
            estilos["Normal"],
        ),
        Spacer(1, 14),
    ]

    def fmt_cop(valor: float) -> str:
        return f"$ {valor:,.2f}"

    tabla_resumen = Table(
        [
            ["Indicador / Rubro", "Valor (COP)"],
            ["Saldo Caja Menor", fmt_cop(res["saldo_caja_menor"])],
            ["Saldo Cuentas Bancarias", fmt_cop(res["saldo_bancos"])],
            ["Inversiones Vigentes", fmt_cop(res["inversiones_vigentes"])],
            ["Liquidez Total", fmt_cop(res["liquidez_total"])],
            ["Cartera por Cobrar (Pendiente)", fmt_cop(res["cartera_por_cobrar"])],
            ["Cartera por Pagar (Pendiente)", fmt_cop(res["cartera_por_pagar"])],
            ["Posición Neta Cartera (CxC - CxP)", fmt_cop(res["posicion_neta_cartera"])],
            ["Flujo Neto del Período", fmt_cop(res["flujo_neto_periodo"])],
        ],
        colWidths=[340, 170],
    )
    tabla_resumen.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1F4E78")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("ALIGN", (1, 1), (1, -1), "RIGHT"),
                ("GRID", (0, 0), (-1, -1), 0.5, colors.grey),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F4F7FA")]),
                ("FONTNAME", (0, 4), (-1, 4), "Helvetica-Bold"),
                ("FONTNAME", (0, 7), (-1, 8), "Helvetica-Bold"),
            ]
        )
    )
    elementos.append(tabla_resumen)

    doc.build(elementos)
    buffer.seek(0)

    nombre_archivo = f"reporte_financiero_betania_{date.today().isoformat()}.pdf"
    return StreamingResponse(
        buffer,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{nombre_archivo}"'},
    )