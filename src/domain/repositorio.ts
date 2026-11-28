import { existsSync } from "node:fs";
import { join } from "node:path";
import { fx } from "../data/paths.js";
import { daysBetween, digits, iso, listFiles, norm, parseDate, pick, readJson, today } from "../data/io.js";

const REPO = (...p: string[]) => fx("reto-01", "repositorio", ...p);

// ─────────────── Datos corporativos (aplanados a claves maestras) ───────────────
let datosCache: Record<string, string> | undefined;

function aplanar(obj: any, pref = "", outp: Record<string, string> = {}) {
  for (const [k, v] of Object.entries(obj ?? {})) {
    const key = pref ? `${pref}_${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) aplanar(v, key, outp);
    else outp[norm(key).replace(/ /g, "_")] = Array.isArray(v) ? v.join(", ") : String(v);
    // también la subclave sola (banco, swift…) si no choca
    if (pref && !(v && typeof v === "object") && outp[norm(k).replace(/ /g, "_")] === undefined) outp[norm(k).replace(/ /g, "_")] = Array.isArray(v) ? v.join(", ") : String(v);
  }
  return outp;
}

/** Dígito de verificación DIAN (Colombia). */
export function dvNit(nit: string): string {
  const pesos = [3, 7, 13, 17, 19, 23, 29, 37, 41, 43, 47, 53, 59, 67, 71];
  const d = digits(nit).split("").reverse();
  const s = d.reduce((a, n, i) => a + Number(n) * pesos[i], 0) % 11;
  return String(s > 1 ? 11 - s : s);
}

export function datosPeriferia(): Record<string, string> {
  if (datosCache) return datosCache;
  const file = listFiles(REPO()).find((f) => /\.json$/i.test(f) && !/indice|vigencia/i.test(f));
  if (!file) throw new Error("No se encontró el JSON de datos corporativos en repositorio/");
  const raw = readJson(REPO(file));
  // Si viene por país/entidad, se usa la entidad principal (CO) y se aplana
  const base = pick(raw, ["entidades.CO", "periferia", "empresa", "datos"]) ?? raw;
  const d = aplanar(base);
  // Derivados y alias frecuentes
  const nit = digits(d.nit ?? d.numero_identificacion ?? "");
  if (nit) {
    const nitBase = d.dv ? nit : nit.slice(0, -1);
    d.nit = nitBase.length >= 9 ? nitBase : nit;
    d.dv ??= dvNit(d.nit);
    d.nit_completo = `${d.nit}-${d.dv}`;
  }
  d.titular_cuenta ??= d.cuenta_bancaria_titular ?? d.titular;
  d.representante_legal_nombre ??= d.representante_legal;
  d.contacto_comercial_nombre ??= d.contacto_comercial;
  datosCache = d;
  return d;
}

export function validarNit(): { nit: string; dv: string; dvCalculado: string; ok: boolean } {
  const d = datosPeriferia();
  const dvCalculado = dvNit(d.nit);
  return { nit: d.nit, dv: d.dv, dvCalculado, ok: dvCalculado === d.dv };
}

// ─────────────── Soportes e índice de vigencias ───────────────
export interface Soporte { tipo: string; nombre?: string; archivo?: string; ruta?: string; existe: boolean; fechaExpedicion?: string; vigenciaDias?: number | null; periodo?: string }

const ALIAS_SOPORTE: Record<string, string[]> = {
  camara_comercio: ["camara", "camara de comercio", "existencia y representacion", "certificado de existencia", "registro mercantil"],
  rut: ["rut", "registro unico tributario"],
  certificacion_bancaria: ["bancaria", "certificacion bancaria", "certificado bancario"],
  estados_financieros: ["estados financieros", "balance", "eeff", "financial statements"],
  parafiscales: ["parafiscales", "seguridad social", "aportes"],
  cedula_representante: ["cedula", "documento representante", "identificacion representante"],
};
export function tipoCanonico(t: string): string {
  const n = norm(t);
  for (const [k, al] of Object.entries(ALIAS_SOPORTE)) if (norm(k) === n || al.some((a) => n.includes(a))) return k;
  return n.replace(/ /g, "_");
}

export function soportes(): Soporte[] {
  const dir = existsSync(REPO("soportes")) ? REPO("soportes") : REPO();
  const idxFile = listFiles(dir).find((f) => /indice|vigencia/i.test(f) && /\.json$/i.test(f)) ?? listFiles(REPO()).find((f) => /indice|vigencia/i.test(f));
  const raw = idxFile ? readJson(existsSync(join(dir, idxFile)) ? join(dir, idxFile) : REPO(idxFile)) : [];
  const arr: any[] = Array.isArray(raw) ? raw : pick(raw, ["soportes", "documentos", "items"]) ?? Object.entries(raw).map(([tipo, v]: any) => ({ tipo, ...v }));
  return arr.map((s) => {
    const archivo = pick<string>(s, ["archivo", "file", "nombre_archivo", "ruta"]);
    const ruta = archivo ? join(dir, archivo.split(/[\\/]/).pop()!) : undefined;
    const venc = pick<string>(s, ["fecha_vencimiento", "vence", "vigente_hasta"]);
    const fe = pick<string>(s, ["fecha_expedicion", "fecha_emision", "expedicion", "fecha"]);
    let vig = pick<number | null>(s, ["vigencia_dias", "vigencia", "dias_vigencia"]);
    if (vig === undefined && venc && fe) vig = daysBetween(parseDate(fe)!, parseDate(venc)!);
    return {
      tipo: tipoCanonico(String(pick(s, ["tipo", "id", "codigo", "nombre"]) ?? archivo ?? "")),
      nombre: pick(s, ["nombre", "descripcion"]), archivo, ruta, existe: !!ruta && existsSync(ruta),
      fechaExpedicion: iso(parseDate(fe)), vigenciaDias: vig === undefined ? null : vig, periodo: pick(s, ["periodo", "anio", "ano"]),
    };
  });
}

export interface VerificacionSoporte { tipo: string; requerido: boolean; disponible: boolean; archivo?: string; fechaExpedicion?: string; edadDias?: number; maxDias?: number | null; vigente: boolean; venceEnDias?: number; estado: "VIGENTE" | "POR_VENCER" | "VENCIDO" | "NO_DISPONIBLE"; detalle: string }

/**
 * Vigencia efectiva: manda la antigüedad máxima que exige el CLIENTE; si no la define, la vigencia del índice.
 * (Si el PRD oficial dice "la más estricta", cambiar VIGENCIA_REGLA=estricta.)
 */
export function verificarSoporte(tipo: string, maxCliente: number | null | undefined, ref = today()): VerificacionSoporte {
  const t = tipoCanonico(tipo);
  const s = soportes().find((x) => x.tipo === t);
  if (!s || !s.existe) return { tipo: t, requerido: true, disponible: false, vigente: false, estado: "NO_DISPONIBLE", maxDias: maxCliente ?? null, detalle: s ? `Indexado pero el archivo ${s.archivo} no existe` : "No existe en el repositorio de soportes" };
  const fe = parseDate(s.fechaExpedicion);
  const edad = fe ? daysBetween(fe, ref) : undefined;
  const limites = [maxCliente, s.vigenciaDias].filter((x): x is number => typeof x === "number");
  const max = process.env.VIGENCIA_REGLA === "estricta"
    ? (limites.length ? Math.min(...limites) : null)
    : (typeof maxCliente === "number" ? maxCliente : s.vigenciaDias ?? null);
  const vigente = max == null || (edad != null && edad <= max);
  const venceEn = max != null && edad != null ? max - edad : undefined;
  const estado = !vigente ? "VENCIDO" : venceEn != null && venceEn <= 5 ? "POR_VENCER" : "VIGENTE";
  return {
    tipo: t, requerido: true, disponible: true, archivo: s.archivo, fechaExpedicion: s.fechaExpedicion, edadDias: edad, maxDias: max, vigente, venceEnDias: venceEn, estado,
    detalle: max == null ? "Sin vencimiento" : `Expedido hace ${edad} días; máximo permitido ${max} días${!vigente ? " → solicitar uno nuevo" : venceEn != null && venceEn <= 5 ? ` → vence en ${venceEn} días` : ""}`,
  };
}
