import ExcelJS from "exceljs";
import JSZip from "jszip";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { out } from "../data/paths.js";
import { iso, today } from "../data/io.js";
import type { Caso, Mapeo } from "./casos.js";
import { datosPeriferia, soportes, tipoCanonico, type VerificacionSoporte } from "./repositorio.js";

/** WinAnsi (fuentes estándar de PDF) no cubre todos los caracteres: se reemplazan los no soportados. */
const winAnsi = (s: string) => s.replace(/[≤≥→✓✗•]/g, (c) => ({ "≤": "<=", "≥": ">=", "→": "->", "✓": "OK", "✗": "X", "•": "-" }[c]!)).replace(/[^\x00-\xFF]/g, "?");

export async function generarExcel(caso: Caso, mapeo: Mapeo[]): Promise<string> {
  const wb = new ExcelJS.Workbook();
  const usaPlantilla = !!caso.plantillaArchivo?.endsWith(".xlsx");
  if (usaPlantilla) await wb.xlsx.readFile(caso.plantillaArchivo!);
  const hojaDef = caso.campos.find((c) => c.hoja)?.hoja ?? "Registro";
  let filaLibre = 2;
  for (const m of mapeo) {
    const c = caso.campos.find((x) => x.etiqueta === m.etiqueta)!;
    const ws = wb.getWorksheet(c.hoja ?? hojaDef) ?? wb.worksheets[0] ?? wb.addWorksheet(hojaDef);
    if (!usaPlantilla && ws.rowCount === 0) { ws.getCell("A1").value = `Registro de proveedor — ${caso.cliente}`; ws.getCell("A1").font = { bold: true, size: 13 }; }
    let celda = c.celda;
    if (!celda) { celda = `B${filaLibre}`; ws.getCell(`A${filaLibre++}`).value = m.etiqueta; }
    else if (!usaPlantilla) {
      // sin plantilla: escribir la etiqueta a la izquierda de la celda de valor
      const cell = ws.getCell(celda);
      if (Number(cell.col) > 1) { const lbl = ws.getCell(Number(cell.row), Number(cell.col) - 1); if (!lbl.value) { lbl.value = m.etiqueta; lbl.font = { bold: true }; } }
    }
    const cell = ws.getCell(celda);
    cell.value = m.faltante ? "PENDIENTE" : (m.valor ?? "");
    if (m.faltante) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFE699" } };
  }
  wb.worksheets.forEach((ws) => ws.columns.forEach((col) => { col.width = Math.max(col.width ?? 10, 28); }));
  const f = out("formularios", caso.id, `registro-proveedor-${caso.id}.xlsx`);
  await wb.xlsx.writeFile(f);
  return f;
}

export async function generarPdf(caso: Caso, mapeo: Mapeo[]): Promise<string> {
  const f = out("formularios", caso.id, `registro-proveedor-${caso.id}.pdf`);
  if (caso.plantillaArchivo?.endsWith(".pdf")) {
    const pdf = await PDFDocument.load(readFileSync(caso.plantillaArchivo));
    const form = pdf.getForm();
    const nombres = form.getFields().map((x) => x.getName());
    const noEncontrados: string[] = [];
    for (const m of mapeo) {
      const campo = caso.campos.find((x) => x.etiqueta === m.etiqueta)?.campo;
      if (!campo || !nombres.includes(campo)) { noEncontrados.push(m.etiqueta); continue; }
      form.getTextField(campo).setText(winAnsi(m.faltante ? "PENDIENTE" : m.valor ?? ""));
    }
    if (noEncontrados.length) console.warn(`Campos sin AcroForm en plantilla (${caso.id}): ${noEncontrados.join(", ")}`);
    writeFileSync(f, await pdf.save());
    return f;
  }
  // Sin plantilla: se genera un formulario PDF limpio con tabla etiqueta/valor y bloque de firma
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  let page = pdf.addPage([595, 842]); let y = 790;
  page.drawText(winAnsi(`REGISTRO DE PROVEEDOR — ${caso.cliente}`), { x: 40, y, size: 13, font: bold }); y -= 18;
  page.drawText(winAnsi(`Proveedor: ${datosPeriferia().razon_social ?? ""} · Fecha: ${iso(today())}`), { x: 40, y, size: 9, font, color: rgb(0.35, 0.35, 0.35) }); y -= 26;
  for (const m of mapeo) {
    if (y < 140) { page = pdf.addPage([595, 842]); y = 790; }
    page.drawText(winAnsi(m.etiqueta), { x: 40, y, size: 9, font: bold });
    page.drawText(winAnsi((m.faltante ? "PENDIENTE" : m.valor ?? "").slice(0, 80)), { x: 230, y, size: 9, font, color: m.faltante ? rgb(0.75, 0.1, 0.1) : rgb(0, 0, 0) });
    page.drawLine({ start: { x: 225, y: y - 4 }, end: { x: 555, y: y - 4 }, thickness: 0.4, color: rgb(0.8, 0.8, 0.8) });
    y -= 22;
  }
  const d = datosPeriferia();
  y = Math.min(y - 30, 120);
  page.drawLine({ start: { x: 40, y }, end: { x: 260, y }, thickness: 0.8 });
  page.drawText(winAnsi(`Firma representante legal: ${d.representante_legal_nombre ?? ""}`), { x: 40, y: y - 14, size: 9, font });
  page.drawText(winAnsi(`${d.representante_legal_tipo_documento ?? "Doc."} ${d.representante_legal_documento ?? ""}`), { x: 40, y: y - 28, size: 9, font });
  writeFileSync(f, await pdf.save());
  return f;
}

export interface Paquete { estado: "LISTO_PARA_FIRMA" | "CON_OBSERVACIONES"; carpeta: string; zip: string; archivos: string[]; observaciones: string[] }

export async function armarPaquete(caso: Caso, mapeo: Mapeo[], verif: VerificacionSoporte[], formulario: string, justificacion?: string): Promise<Paquete> {
  const carpetaRel = join("paquetes", caso.id);
  const archivos: string[] = [];
  const copiar = (src: string, nombre: string) => { const dst = out(carpetaRel, nombre); copyFileSync(src, dst); archivos.push(nombre); };
  copiar(formulario, formulario.split(/[\\/]/).pop()!);
  const sop = soportes();
  verif.filter((v) => v.disponible).forEach((v, i) => {
    const s = sop.find((x) => x.tipo === tipoCanonico(v.tipo));
    if (s?.ruta && existsSync(s.ruta)) copiar(s.ruta, `${String(i + 1).padStart(2, "0")}-${s.archivo}`);
  });
  const observaciones = [
    ...mapeo.filter((m) => m.faltante).map((m) => `Campo sin dato: "${m.etiqueta}"`),
    ...mapeo.filter((m) => !m.faltante && m.metodo === "APROXIMADO").map((m) => `Campo mapeado por aproximación (verificar): "${m.etiqueta}" → ${m.clave}`),
    ...verif.filter((v) => !v.vigente).map((v) => `Soporte ${v.tipo}: ${v.estado} — ${v.detalle}`),
  ];
  const d = datosPeriferia();
  const checklist = [
    `# Paquete de registro de proveedor — ${caso.cliente}`, ``,
    `- Caso: ${caso.id} · País: ${caso.pais ?? "—"} · Formato: ${caso.formato.toUpperCase()}`,
    `- Fecha de armado: ${iso(today())} · Fecha límite del cliente: ${caso.fechaLimite ?? "—"}`,
    `- Estado: **${observaciones.length ? "CON OBSERVACIONES" : "LISTO PARA FIRMA"}**`, ``,
    `## Para firma de: ${d.representante_legal_nombre ?? "Representante legal"} (${d.representante_legal_cargo ?? ""})`, ``,
    `## Contenido`, ...archivos.map((a) => `- [x] ${a}`), ``,
    `## Soportes`, `| Soporte | Estado | Expedición | Detalle |`, `|---|---|---|---|`,
    ...verif.map((v) => `| ${v.tipo} | ${v.estado} | ${v.fechaExpedicion ?? "—"} | ${v.detalle} |`), ``,
    `## Observaciones`, ...(observaciones.length ? observaciones.map((o) => `- ${o}`) : ["- Ninguna"]),
    ...(justificacion ? [``, `## Justificación para enviar con observaciones`, justificacion] : []),
  ].join("\n");
  writeFileSync(out(carpetaRel, "LEEME-checklist.md"), checklist); archivos.push("LEEME-checklist.md");
  const zip = new JSZip();
  for (const a of archivos) zip.file(a, readFileSync(out(carpetaRel, a)));
  const zipPath = out("paquetes", `${caso.id}.zip`);
  writeFileSync(zipPath, await zip.generateAsync({ type: "nodebuffer" }));
  return { estado: observaciones.length ? "CON_OBSERVACIONES" : "LISTO_PARA_FIRMA", carpeta: `/out/paquetes/${caso.id}/`, zip: `/out/paquetes/${caso.id}.zip`, archivos, observaciones };
}
