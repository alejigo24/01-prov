import { existsSync } from "node:fs";
import { join } from "node:path";
import { fx } from "../data/paths.js";
import { listDirs, listFiles, norm, pick, readJson } from "../data/io.js";
import { datosPeriferia } from "./repositorio.js";

const CASOS = (...p: string[]) => fx("reto-01", "casos", ...p);
export const listarCasos = () => listDirs(CASOS());

export interface CampoPlantilla { etiqueta: string; hoja?: string; celda?: string; campo?: string }
export interface Caso {
  id: string; cliente: string; pais?: string; formato: "excel" | "pdf"; fechaSolicitud?: string; fechaLimite?: string; contactoCliente?: string;
  campos: CampoPlantilla[]; soportesRequeridos: { tipo: string; vigenciaMaximaDias?: number | null }[];
  plantillaArchivo?: string; raw: any;
}

export function cargarCaso(id: string): Caso {
  const dir = CASOS(id);
  const files = listFiles(dir);
  if (!files.length) throw new Error(`No existe el caso ${id}. Disponibles: ${listarCasos().join(", ")}`);
  const solFile = files.find((f) => /solicitud.*\.json$/i.test(f)) ?? files.find((f) => /\.json$/i.test(f) && !/plantilla|celdas|campos/i.test(f));
  const s = solFile ? readJson(join(dir, solFile)) : {};
  const plFile = files.find((f) => /(plantilla|celdas|campos|mapa).*\.json$/i.test(f));
  const plRaw = plFile ? readJson(join(dir, plFile)) : undefined;
  const plArr: any[] = plRaw ? (Array.isArray(plRaw) ? plRaw : pick(plRaw, ["campos", "celdas", "fields", "items"]) ?? Object.entries(plRaw).map(([etiqueta, ref]) => (typeof ref === "string" && /^[A-Z]+\d+$/.test(ref) ? { etiqueta, celda: ref } : { etiqueta, campo: ref }))) : [];
  const solicitados: string[] = pick(s, ["campos_solicitados", "campos", "etiquetas"]) ?? [];
  const campos: CampoPlantilla[] = plArr.length
    ? plArr.map((c) => ({ etiqueta: String(pick(c, ["etiqueta", "label", "campo_cliente", "nombre"]) ?? ""), hoja: pick(c, ["hoja", "sheet"]), celda: pick(c, ["celda", "cell"]), campo: pick(c, ["campo", "field", "nombre_campo"]) }))
    : solicitados.map((e) => ({ etiqueta: typeof e === "string" ? e : String(pick(e, ["etiqueta", "label"])) }));
  const plantillaArchivo = files.find((f) => /\.(xlsx|pdf)$/i.test(f));
  const formatoRaw = String(pick(s, ["formato", "tipo_formulario", "format"]) ?? (plantillaArchivo?.endsWith(".pdf") || campos.some((c) => c.campo) ? "pdf" : "excel"));
  return {
    id, cliente: String(pick(s, ["cliente", "razon_social_cliente", "empresa"]) ?? id), pais: pick(s, ["pais", "country"]),
    formato: /pdf/i.test(formatoRaw) ? "pdf" : "excel",
    fechaSolicitud: pick(s, ["fecha_solicitud", "fecha"]), fechaLimite: pick(s, ["fecha_limite", "fecha_entrega", "plazo"]), contactoCliente: pick(s, ["contacto_cliente", "email_cliente", "contacto"]),
    campos,
    soportesRequeridos: (pick<any[]>(s, ["soportes_requeridos", "soportes", "documentos_requeridos"]) ?? []).map((x) => (typeof x === "string" ? { tipo: x } : { tipo: String(pick(x, ["tipo", "nombre", "documento"])), vigenciaMaximaDias: pick(x, ["vigencia_maxima_dias", "vigencia_dias", "max_dias", "antiguedad_maxima_dias"]) ?? null })),
    plantillaArchivo: plantillaArchivo ? join(dir, plantillaArchivo) : undefined,
    raw: s,
  };
}

// ─────────────── Mapeo etiqueta del cliente → clave maestra (glosario) ───────────────
type Glosario = Record<string, string[]>;
let gloCache: Glosario | undefined;
export function glosario(): Glosario {
  if (gloCache) return gloCache;
  const f = fx("reto-01", "glosario-campos.json");
  const raw = existsSync(f) ? readJson(f) : {};
  const g: Glosario = {};
  if (Array.isArray(raw)) raw.forEach((x) => { const k = String(pick(x, ["clave", "clave_maestra", "key", "campo"])); g[k] = [...(g[k] ?? []), ...((pick<string[]>(x, ["sinonimos", "synonyms", "etiquetas"]) ?? []))]; });
  else for (const [k, v] of Object.entries<any>(raw.campos ?? raw)) {
    if (Array.isArray(v)) g[k] = v;
    else if (typeof v === "string") g[v] = [...(g[v] ?? []), k]; // formato {sinonimo: clave}
    else if (v && typeof v === "object") g[k] = pick(v, ["sinonimos", "synonyms", "etiquetas"]) ?? [];
  }
  gloCache = g;
  return g;
}

const tokens = (s: string) => new Set(norm(s).split(" ").filter((t) => t.length > 2 && !["del", "las", "los", "para", "con", "sin", "the"].includes(t)));
const jaccard = (a: Set<string>, b: Set<string>) => { const i = [...a].filter((x) => b.has(x)).length; return i / (a.size + b.size - i || 1); };

export interface Mapeo { etiqueta: string; destino?: string; clave?: string; metodo: "GLOSARIO" | "CLAVE_DIRECTA" | "APROXIMADO" | "MANUAL" | "SIN_MAPEO"; confianza: number; valor?: string; faltante: boolean; nota?: string }

export function mapearCampos(caso: Caso, manuales: Record<string, string> = {}): Mapeo[] {
  const g = glosario(); const datos = datosPeriferia();
  const manualN = Object.fromEntries(Object.entries(manuales).map(([k, v]) => [norm(k), v]));
  return caso.campos.map((c) => {
    const destino = c.celda ? `${c.hoja ? c.hoja + "!" : ""}${c.celda}` : c.campo;
    const n = norm(c.etiqueta);
    let clave: string | undefined; let metodo: Mapeo["metodo"] = "SIN_MAPEO"; let confianza = 0;
    for (const [k, syns] of Object.entries(g)) if (syns.some((s) => norm(s) === n)) { clave = k; metodo = "GLOSARIO"; confianza = 1; break; }
    if (!clave) { const k = Object.keys(datos).find((k) => norm(k) === n.replace(/ /g, "_") || norm(k) === n); if (k) { clave = k; metodo = "CLAVE_DIRECTA"; confianza = 0.9; } }
    if (!clave) {
      let best = { k: "", s: 0 };
      const te = tokens(c.etiqueta);
      for (const [k, syns] of Object.entries(g)) for (const s of [k.replace(/_/g, " "), ...syns]) { const sc = jaccard(te, tokens(s)); if (sc > best.s) best = { k, s: sc }; }
      if (best.s >= 0.5) { clave = best.k; metodo = "APROXIMADO"; confianza = +Math.min(0.8, best.s).toFixed(2); }
    }
    let valor = clave ? datos[norm(clave).replace(/ /g, "_")] : undefined;
    let nota: string | undefined;
    if (manualN[n] !== undefined) { valor = manualN[n]; metodo = "MANUAL"; confianza = 1; nota = "Valor provisto por el usuario"; }
    if (clave && valor === undefined && metodo !== "MANUAL") nota = `Clave '${clave}' sin valor en el repositorio`;
    if (!clave && metodo !== "MANUAL") nota = "Etiqueta sin equivalencia en el glosario";
    return { etiqueta: c.etiqueta, destino, clave, metodo, confianza, valor, faltante: valor === undefined || valor === "", nota };
  });
}
