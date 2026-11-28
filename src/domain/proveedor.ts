/**
 * Registro como proveedor: HU-1 leer solicitud · HU-2 mapear al maestro (glosario + RN1/RN2)
 * HU-3 generar formulario (xlsx / pdf / portal) · HU-4 paquete para firma (RN3) · RN5 log por caso.
 */
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import ExcelJS from "exceljs";
import { PDFDocument, StandardFonts } from "pdf-lib";

export type Resultado<T> = { ok: true; data: T } | { ok: false; error: string };
type Formato = "xlsx" | "pdf" | "portal";

const fx = (directory: string, ...p: string[]) => join(directory, process.env.FIXTURES_DIR ?? "fixtures", "reto-01", ...p);
const outCaso = (directory: string, caso: string, ...p: string[]) => {
  const d = join(directory, process.env.OUT_DIR ?? "out", caso);
  mkdirSync(d, { recursive: true });
  return join(d, ...p);
};

const SolicitudSchema = z.object({ id: z.string(), de: z.string(), asunto: z.string(), fecha: z.string(), pais: z.enum(["CO", "EC", "PE", "PA", "HN"]), cliente: z.string(), cuerpo: z.string(), formato: z.enum(["xlsx", "pdf", "portal"]), adjuntos: z.array(z.string()).default([]) });
const CeldaSchema = z.object({ hoja: z.string(), celda_etiqueta: z.string(), etiqueta: z.string(), celda_valor: z.string() });
const CampoPdfSchema = z.object({ etiqueta: z.string(), obligatorio: z.boolean().default(false) });
const SoporteSchema = z.object({ tipo: z.string(), archivo: z.string(), vigencia_hasta: z.string().nullable(), pais_emisor: z.string(), descripcion: z.string().optional() });

export interface CampoSolicitado { etiqueta: string; obligatorio: boolean; hoja?: string; celda_etiqueta?: string; celda_valor?: string }
export interface Solicitud { caso: string; pais: string; cliente: string; formato: Formato; de: string; fecha: string; campos: CampoSolicitado[]; soportes: string[]; plantilla: string | null; ambiguos: string[] }

function leerJson(ruta: string): Resultado<unknown> {
  try { return { ok: true, data: JSON.parse(readFileSync(ruta, "utf8")) }; }
  catch (e) { return { ok: false, error: `Archivo corrupto o ilegible (${ruta.split(/[\\/]/).slice(-2).join("/")}): ${e instanceof Error ? e.message : String(e)}` }; }
}

/** RN5 · log por caso. */
export function logCaso(directory: string, caso: string, herramienta: string, ok: boolean, resumen: string) {
  appendFileSync(outCaso(directory, caso, "log.jsonl"), JSON.stringify({ ts: new Date().toISOString(), herramienta, ok, resumen }) + "\n");
}

// ---------- RN1 · identificador tributario por país ----------
export const ID_TRIBUTARIO: Record<string, string> = { CO: "NIT", EC: "RUC", PE: "RUC", PA: "RUC", HN: "RTN" };
const ETIQUETAS_TRIBUTARIAS = new Set(["nit", "ruc", "rtn", "identificacion tributaria", "numero de identificacion fiscal"]);
const AMBIGUAS = new Set(["identificacion tributaria", "numero de identificacion fiscal"]);
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9/ ]+/g, " ").replace(/\s+/g, " ").trim();

// ---------- HU-1 ----------
export function leerSolicitud(directory: string, caso: string): Resultado<Solicitud> {
  const dir = fx(directory, "casos", caso);
  if (!existsSync(dir)) return { ok: false, error: `No existe el caso "${caso}" en fixtures/reto-01/casos/.` };
  const sj = leerJson(join(dir, "solicitud.json"));
  if (!sj.ok) return sj;
  const s = SolicitudSchema.safeParse(sj.data);
  if (!s.success) return { ok: false, error: `solicitud.json inválida: ${s.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}` };

  let campos: CampoSolicitado[] = [];
  let plantilla: string | null = null;
  if (s.data.formato === "xlsx") {
    plantilla = "plantilla-celdas.json";
    const p = leerJson(join(dir, plantilla));
    if (!p.ok) return p;
    const c = z.array(CeldaSchema).safeParse(p.data);
    if (!c.success) return { ok: false, error: "plantilla-celdas.json corrupta: no tiene la forma { hoja, celda_etiqueta, etiqueta, celda_valor }[]." };
    campos = c.data.map((x) => ({ etiqueta: x.etiqueta, obligatorio: true, hoja: x.hoja, celda_etiqueta: x.celda_etiqueta, celda_valor: x.celda_valor }));
  } else if (s.data.formato === "pdf") {
    plantilla = "plantilla-campos.json";
    const p = leerJson(join(dir, plantilla));
    if (!p.ok) return p;
    const c = z.array(CampoPdfSchema).safeParse(p.data);
    if (!c.success) return { ok: false, error: "plantilla-campos.json corrupta: no tiene la forma { etiqueta, obligatorio }[]." };
    campos = c.data;
  } else {
    // Portal: si el cliente compartió la lista de campos del portal (plantilla-campos.json) se usa tal cual;
    // si no, se proponen los campos estándar de un alta de proveedor.
    const p = existsSync(join(dir, "plantilla-campos.json")) ? leerJson(join(dir, "plantilla-campos.json")) : null;
    const c = p?.ok ? z.array(CampoPdfSchema).safeParse(p.data) : null;
    if (c?.success) { plantilla = "plantilla-campos.json"; campos = c.data; }
    else campos = ["Razón social", "Identificación tributaria", "Dirección", "Teléfono", "Correo electrónico", "Representante legal"].map((etiqueta) => ({ etiqueta, obligatorio: true }));
  }
  const se = leerJson(join(dir, "soportes-exigidos.json"));
  const soportes = se.ok ? z.array(z.string()).catch([]).parse(se.data) : [];
  const ambiguos = campos.filter((c) => AMBIGUAS.has(norm(c.etiqueta))).map((c) => `${c.etiqueta} → ${ID_TRIBUTARIO[s.data.pais]} (${s.data.pais})`);
  return { ok: true, data: { caso, pais: s.data.pais, cliente: s.data.cliente, formato: s.data.formato, de: s.data.de, fecha: s.data.fecha, campos, soportes, plantilla, ambiguos } };
}

// ---------- HU-2 ----------
export interface CampoMapeado { etiqueta: string; estado: "lleno" | "faltante" | "requiere_confirmacion"; valor: string | null; ruta: string | null; confianza: number; nota?: string; hoja?: string; celda_etiqueta?: string; celda_valor?: string; obligatorio: boolean }
export interface Mapeo { llenos: CampoMapeado[]; faltantes: CampoMapeado[]; requiere_confirmacion: CampoMapeado[]; campos: CampoMapeado[] }

type JsonObj = { [k: string]: unknown };
function valorEnRuta(obj: JsonObj, ruta: string): string | null {
  let cur: unknown = obj;
  for (const p of ruta.split(".")) { if (cur && typeof cur === "object" && p in (cur as JsonObj)) cur = (cur as JsonObj)[p]; else return null; }
  if (cur === null || cur === undefined || typeof cur === "object") return null;
  return String(cur);
}

function similitud(a: string, b: string): number {
  const bg = (s: string) => { const t = norm(s); const m = new Map<string, number>(); for (let i = 0; i < t.length - 1; i++) { const k = t.slice(i, i + 2); m.set(k, (m.get(k) ?? 0) + 1); } return m; };
  const x = bg(a), y = bg(b); let inter = 0, total = 0;
  for (const [k, n] of x) { inter += Math.min(n, y.get(k) ?? 0); total += n; }
  for (const n of y.values()) total += n;
  return total ? (2 * inter) / total : 0;
}

export function mapearCampos(directory: string, sol: Solicitud, campos: CampoSolicitado[] = sol.campos): Resultado<Mapeo> {
  const m = leerJson(fx(directory, "repositorio", "maestro.json"));
  if (!m.ok) return m;
  const g = leerJson(fx(directory, "glosario-campos.json"));
  if (!g.ok) return g;
  const maestro = m.data as JsonObj;
  const glosario = z.record(z.string(), z.string()).parse(g.data);
  const glosarioNorm = new Map(Object.entries(glosario).map(([k, v]) => [norm(k), v]));

  const resultado = campos.map((c): CampoMapeado => {
    const base = { etiqueta: c.etiqueta, hoja: c.hoja, celda_etiqueta: c.celda_etiqueta, celda_valor: c.celda_valor, obligatorio: c.obligatorio };
    const clave = norm(c.etiqueta);
    let ruta = glosarioNorm.get(clave) ?? null;
    let confianza = ruta ? 1 : 0;
    let nota: string | undefined;
    if (!ruta) {
      // Sinónimo aproximado: mejor coincidencia del glosario
      let mejor: [string, number] | null = null;
      for (const [k, v] of glosarioNorm) { const s = similitud(clave, k); if (!mejor || s > mejor[1]) { mejor = [v, s]; nota = `aproximado a "${k}"`; } }
      if (mejor && mejor[1] >= 0.6) { ruta = mejor[0]; confianza = +mejor[1].toFixed(2); } else nota = undefined;
    }
    const valor = ruta ? valorEnRuta(maestro, ruta) : null;
    if (!ruta || valor === null) return { ...base, estado: "faltante", valor: null, ruta, confianza: 0, nota: ruta ? `la clave ${ruta} no tiene valor en el maestro` : "sin equivalente en el maestro ni en el glosario" };

    // RN1 · identificador tributario por país
    if (ETIQUETAS_TRIBUTARIAS.has(clave) && sol.pais !== "CO") return { ...base, estado: "requiere_confirmacion", valor, ruta, confianza: 0.6, nota: `identificador extranjero: el cliente (${sol.pais}) pide ${ID_TRIBUTARIO[sol.pais]}; Periferia solo tiene NIT colombiano` };
    if (AMBIGUAS.has(clave)) return { ...base, estado: "requiere_confirmacion", valor, ruta, confianza: 0.7, nota: `etiqueta ambigua: equivale a ${ID_TRIBUTARIO[sol.pais]} en ${sol.pais}` };
    if (confianza < 0.8) return { ...base, estado: "requiere_confirmacion", valor, ruta, confianza, nota };
    return { ...base, estado: "lleno", valor, ruta, confianza };
  });
  return { ok: true, data: { campos: resultado, llenos: resultado.filter((x) => x.estado === "lleno"), faltantes: resultado.filter((x) => x.estado === "faltante"), requiere_confirmacion: resultado.filter((x) => x.estado === "requiere_confirmacion") } };
}

// ---------- HU-3 ----------
const seguroPdf = (s: string) => s.replace(/[^\x20-\x7E -ÿ]/g, "?");

export async function generarFormulario(directory: string, sol: Solicitud, mapeo: Mapeo): Promise<Resultado<{ ruta: string; formato: Formato; nota?: string }>> {
  const rel = (f: string) => f.slice(directory.length).replace(/^[\\/]/, "").replace(/\\/g, "/");
  if (sol.formato === "xlsx") {
    const wb = new ExcelJS.Workbook();
    for (const c of mapeo.campos) {
      const ws = wb.getWorksheet(c.hoja ?? "Hoja1") ?? wb.addWorksheet(c.hoja ?? "Hoja1");
      if (c.celda_etiqueta) ws.getCell(c.celda_etiqueta).value = c.etiqueta;
      if (c.celda_valor) ws.getCell(c.celda_valor).value = c.valor ?? "";
      ws.getColumn(c.celda_etiqueta?.replace(/\d+/g, "") ?? "A").width = 34;
      ws.getColumn(c.celda_valor?.replace(/\d+/g, "") ?? "B").width = 48;
    }
    const f = outCaso(directory, sol.caso, "formulario.xlsx");
    await wb.xlsx.writeFile(f);
    return { ok: true, data: { ruta: rel(f), formato: "xlsx" } };
  }
  if (sol.formato === "pdf") {
    const pdf = await PDFDocument.create();
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
    let page = pdf.addPage([595, 842]);
    let y = 790;
    page.drawText(seguroPdf(`Formulario de registro de proveedor — ${sol.cliente}`), { x: 50, y, size: 13, font: bold }); y -= 30;
    for (const c of mapeo.campos) {
      if (y < 60) { page = pdf.addPage([595, 842]); y = 790; }
      page.drawText(seguroPdf(`${c.etiqueta}${c.obligatorio ? " *" : ""}`), { x: 50, y, size: 10, font: bold });
      page.drawText(seguroPdf(c.valor ?? "— (faltante)"), { x: 260, y, size: 10, font });
      y -= 20;
    }
    const f = outCaso(directory, sol.caso, "formulario.pdf");
    writeFileSync(f, await pdf.save());
    return { ok: true, data: { ruta: rel(f), formato: "pdf" } };
  }
  const md = [`# Valores para el portal — ${sol.cliente}`, "", "> Formato no soportado: el alta es en un portal web. Copia estos valores; el ingreso de credenciales y el clic en «Enviar» los hace una persona.", "",
    "| Campo | Valor | Estado |", "|---|---|---|", ...mapeo.campos.map((c) => `| ${c.etiqueta} | ${c.valor ?? "—"} | ${c.estado}${c.nota ? ` (${c.nota})` : ""} |`), ""].join("\n");
  const f = outCaso(directory, sol.caso, "valores-portal.md");
  writeFileSync(f, md);
  return { ok: true, data: { ruta: rel(f), formato: "portal", nota: "formato no soportado: se generaron los valores listos para copiar en el portal" } };
}

// ---------- HU-4 ----------
export interface EstadoSoporte { tipo: string; estado: "presente" | "ausente" | "vencido"; archivo?: string; vigencia_hasta?: string | null; descripcion?: string }

export function revisarSoportes(directory: string, exigidos: string[], hoy: string): EstadoSoporte[] {
  const idx = leerJson(fx(directory, "repositorio", "soportes", "index.json"));
  const lista = idx.ok ? z.array(SoporteSchema).catch([]).parse(idx.data) : [];
  return exigidos.map((tipo) => {
    const s = lista.find((x) => x.tipo === tipo);
    if (!s || !existsSync(fx(directory, "repositorio", "soportes", s.archivo))) return { tipo, estado: "ausente" };
    const vencido = !!s.vigencia_hasta && s.vigencia_hasta < hoy;
    return { tipo, estado: vencido ? "vencido" : "presente", archivo: s.archivo, vigencia_hasta: s.vigencia_hasta, descripcion: s.descripcion };
  });
}

const BANCARIOS = /banco|cuenta|swift|titular/i;

export async function armarPaquete(directory: string, sol: Solicitud, mapeo: Mapeo, hoy: string) {
  const form = await generarFormulario(directory, sol, mapeo);
  const dirPaquete = outCaso(directory, sol.caso, "paquete");
  mkdirSync(dirPaquete, { recursive: true });
  if (form.ok) copyFileSync(join(directory, form.data.ruta), join(dirPaquete, form.data.ruta.split("/").pop() ?? "formulario"));
  const soportes = revisarSoportes(directory, sol.soportes, hoy);
  for (const s of soportes) if (s.archivo && s.estado !== "ausente") copyFileSync(fx(directory, "repositorio", "soportes", s.archivo), join(dirPaquete, s.archivo));
  const bloqueos = soportes.filter((s) => s.estado !== "presente").map((s) => `${s.tipo}: ${s.estado}${s.vigencia_hasta ? ` (vigencia ${s.vigencia_hasta})` : ""}`);
  const listo = bloqueos.length === 0;

  const checklist = [
    `# Checklist — ${sol.cliente} (${sol.caso})`, "", `Fecha de revisión: ${hoy} · Estado: **${listo ? "LISTO PARA FIRMA" : "BLOQUEADO"}**`, "",
    "## Soportes exigidos", "", "| Soporte | Estado | Vigencia | Archivo |", "|---|---|---|---|",
    ...soportes.map((s) => `| ${s.tipo} | ${s.estado === "presente" ? "✅ presente" : s.estado === "vencido" ? "⛔ vencido" : "⛔ ausente"} | ${s.vigencia_hasta ?? "—"} | ${s.archivo ?? "—"} |`), "",
    "## Campos del formulario", "", `- Llenos: ${mapeo.llenos.length}`,
    `- Faltantes (no bloquean; completar con el área responsable): ${mapeo.faltantes.length ? mapeo.faltantes.map((f) => f.etiqueta).join(", ") : "ninguno"}`,
    `- Requieren confirmación: ${mapeo.requiere_confirmacion.length ? mapeo.requiere_confirmacion.map((f) => `${f.etiqueta} (${f.nota})`).join("; ") : "ninguno"}`, "",
    `Formulario: ${form.ok ? form.data.ruta : `no generado (${form.error})`}`, "",
  ].join("\n");
  writeFileSync(join(dirPaquete, "checklist.md"), checklist);

  // RN2: el borrador nunca incluye datos bancarios.
  const resumenCampos = mapeo.llenos.filter((c) => !BANCARIOS.test(c.etiqueta)).slice(0, 4).map((c) => `- ${c.etiqueta}: ${c.valor}`);
  const correo = [
    `Para: ${sol.de}`, `Asunto: RE: Registro de Periferia IT Group S.A.S. como proveedor — ${sol.cliente}`, "",
    "Buen día,", "", `Adjuntamos el formulario de registro diligenciado${sol.formato === "portal" ? " (valores para el portal)" : ""} y los soportes solicitados:`, "",
    ...soportes.filter((s) => s.estado === "presente").map((s) => `- ${s.descripcion ?? s.tipo}`), "",
    ...(resumenCampos.length ? ["Datos principales:", ...resumenCampos, ""] : []),
    ...(listo ? [] : [`Pendiente por nuestra parte: ${bloqueos.join("; ")}. Lo enviaremos a la mayor brevedad.`, ""]),
    "Quedamos atentos a cualquier inquietud.", "", "Cordialmente,", "Periferia IT Group S.A.S.", "",
  ].join("\n");
  writeFileSync(join(dirPaquete, "borrador-correo.md"), correo);
  const rel = (f: string) => f.slice(directory.length).replace(/^[\\/]/, "").replace(/\\/g, "/");
  return { ruta: rel(dirPaquete), listo_para_firma: listo, checklist: { soportes, bloqueos, faltantes: mapeo.faltantes.map((f) => f.etiqueta), requiere_confirmacion: mapeo.requiere_confirmacion.map((f) => `${f.etiqueta}: ${f.nota}`) }, formulario: form.ok ? form.data : { error: form.error } };
}

export function simularEnvio(directory: string, sol: Solicitud, pendientes: string[] = []) {
  const f = outCaso(directory, sol.caso, "ENVIO-SIMULADO.md");
  writeFileSync(f, [`# Envío simulado — ${sol.caso}`, "", `- Fecha: ${new Date().toISOString()}`, `- Para: ${sol.de}`, `- Contenido: out/${sol.caso}/paquete/ (formulario, soportes, checklist, borrador de correo)`, "- Confirmado por: analista (confirmación explícita en el chat)",
    `- Estado del paquete: ${pendientes.length ? `NO listo para firma — pendiente: ${pendientes.join("; ")}` : "listo para firma"}`, "", "En producción aquí se enviaría el correo o se entregaría a firma; en el reto solo se escribe este archivo.", ""].join("\n"));
  return f.slice(directory.length).replace(/^[\\/]/, "").replace(/\\/g, "/");
}
