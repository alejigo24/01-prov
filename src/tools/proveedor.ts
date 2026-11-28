/**
 * Herramientas del agente de Registro como Proveedor (PRD 6.2). Cada export → `proveedor_<export>`.
 * Son la ÚNICA fuente de valores que el agente puede afirmar. Importables desde demo.ts sin servidor.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

/** Fecha de ejecución usada al armar cada paquete (por sesión), para que el envío evalúe vigencias igual. */
const fechaUsada = new Map<string, string>();
import { errJson, okJson, tool } from "../core/tool.js";
import { estaConfirmado, marcarPendiente } from "../core/confirmaciones.js";
import { armarPaquete as armar, generarFormulario as generar, leerSolicitud, logCaso, mapearCampos as mapear, simularEnvio as simular, type CampoSolicitado } from "../domain/proveedor.js";

const caso = z.string().describe('Carpeta del caso en fixtures/reto-01/casos/ (p. ej. "co-industrias-delta")');
const hoyDefecto = () => process.env.FECHA_EJECUCION ?? new Date().toISOString().slice(0, 10);

/** Ejecuta y deja RN5 (out/<caso>/log.jsonl) sin importar el resultado. */
async function conLog(directory: string, c: string, herramienta: string, fn: () => Promise<string>): Promise<string> {
  const r = await fn();
  try {
    const j = JSON.parse(r) as { ok: boolean; error?: string };
    // Solo casos que existen: un caso inexistente no debe crear carpetas en out/.
    if (existsSync(join(directory, process.env.FIXTURES_DIR ?? "fixtures", "reto-01", "casos", c))) logCaso(directory, c, herramienta, j.ok, j.ok ? "ok" : String(j.error).slice(0, 200));
  } catch { /* sin log */ }
  return r;
}

export const leer_solicitud = tool({
  description: "Lee la solicitud del cliente y su plantilla: país, cliente, formato de salida (xlsx/pdf/portal), campos solicitados y soportes exigidos.",
  args: { caso },
  async execute({ caso: c }, ctx) {
    return conLog(ctx.directory, c, "proveedor_leer_solicitud", async () => {
      const s = leerSolicitud(ctx.directory, c);
      return s.ok ? okJson({ pais: s.data.pais, cliente: s.data.cliente, formato: s.data.formato, campos: s.data.campos.map((x) => x.etiqueta), soportes: s.data.soportes, requiere_confirmacion: s.data.ambiguos }) : errJson(s.error);
    });
  },
});

export const mapear_campos = tool({
  description: "Cruza cada campo solicitado con el maestro de Periferia y el glosario: lleno (con ruta del dato), faltante o requiere_confirmacion.",
  args: { caso, campos: z.array(z.string()).optional().describe("Etiquetas a mapear (por defecto, todas las de la plantilla)") },
  async execute({ caso: c, campos }, ctx) {
    return conLog(ctx.directory, c, "proveedor_mapear_campos", async () => {
      const s = leerSolicitud(ctx.directory, c);
      if (!s.ok) return errJson(s.error);
      const subset: CampoSolicitado[] | undefined = campos?.length ? s.data.campos.filter((x) => campos.includes(x.etiqueta)) : undefined;
      const m = mapear(ctx.directory, s.data, subset?.length ? subset : undefined);
      if (!m.ok) return errJson(m.error);
      const corto = (x: { etiqueta: string; valor: string | null; ruta: string | null; confianza: number; nota?: string }) => ({ etiqueta: x.etiqueta, valor: x.valor, ruta: x.ruta, confianza: x.confianza, nota: x.nota });
      return okJson({ llenos: m.data.llenos.map(corto), faltantes: m.data.faltantes.map(corto), requiere_confirmacion: m.data.requiere_confirmacion.map(corto) });
    });
  },
});

export const generar_formulario = tool({
  description: "Genera el formulario lleno en el formato del cliente: out/<caso>/formulario.xlsx o .pdf; para portal responde formato no soportado y genera valores-portal.md.",
  args: { caso, mapeo: z.unknown().optional().describe("Resultado de proveedor_mapear_campos (opcional: se recalcula desde el maestro)") },
  async execute({ caso: c }, ctx) {
    return conLog(ctx.directory, c, "proveedor_generar_formulario", async () => {
      const s = leerSolicitud(ctx.directory, c);
      if (!s.ok) return errJson(s.error);
      const m = mapear(ctx.directory, s.data);
      if (!m.ok) return errJson(m.error);
      const f = await generar(ctx.directory, s.data, m.data);
      return f.ok ? okJson(f.data) : errJson(f.error);
    });
  },
});

export const armar_paquete = tool({
  description: "Arma out/<caso>/paquete/ con formulario, soportes, checklist (presentes/ausentes/vencidos) y borrador de correo, e indica si queda listo para firma.",
  args: { caso, hoy: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("Fecha de ejecución YYYY-MM-DD para evaluar vigencias (por defecto FECHA_EJECUCION u hoy)") },
  async execute({ caso: c, hoy }, ctx) {
    return conLog(ctx.directory, c, "proveedor_armar_paquete", async () => {
      const s = leerSolicitud(ctx.directory, c);
      if (!s.ok) return errJson(s.error);
      const m = mapear(ctx.directory, s.data);
      if (!m.ok) return errJson(m.error);
      const p = await armar(ctx.directory, s.data, m.data, hoy ?? hoyDefecto());
      fechaUsada.set(`${ctx.sessionId}:${c}`, hoy ?? hoyDefecto()); // simular_envio evalúa con la misma fecha
      marcarPendiente(ctx.sessionId, c); // cualquier envío requiere confirmación explícita (RN4)
      return okJson(p);
    });
  },
});

export const simular_envio = tool({
  description: "Simula el envío del paquete (escribe out/<caso>/ENVIO-SIMULADO.md) solo si está listo para firma y el usuario confirmó explícitamente en su último mensaje.",
  args: {
    caso,
    confirmado: z.boolean().describe("true SOLO si el usuario confirmó el envío en su último mensaje"),
    hoy: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("Fecha de ejecución YYYY-MM-DD (por defecto la usada al armar el paquete)"),
  },
  async execute({ caso: c, confirmado, hoy }, ctx) {
    return conLog(ctx.directory, c, "proveedor_simular_envio", async () => {
      const s = leerSolicitud(ctx.directory, c);
      if (!s.ok) return errJson(s.error);
      const m = mapear(ctx.directory, s.data);
      if (!m.ok) return errJson(m.error);
      const p = await armar(ctx.directory, s.data, m.data, hoy ?? fechaUsada.get(`${ctx.sessionId}:${c}`) ?? hoyDefecto());
      // RN3 bloquea "listo para firma", no el envío simulado: si el usuario confirma, se envía dejando constancia de lo pendiente (PRD §11).
      if (!confirmado || !estaConfirmado(ctx.sessionId, c)) {
        marcarPendiente(ctx.sessionId, c);
        return errJson("requiere confirmación explícita", { requiere_confirmacion: true, caso: c, confirmaciones: [{ codigo: "RN4", detalle: `Enviar el paquete de ${s.data.cliente} a ${s.data.de}` }] });
      }
      return okJson({ ruta: simular(ctx.directory, s.data, p.checklist.bloqueos), listo_para_firma: p.listo_para_firma, pendientes: p.checklist.bloqueos });
    });
  },
});

export const listar_casos = tool({
  description: "Lista los casos de solicitud disponibles en fixtures/reto-01/casos/.",
  args: {},
  async execute(_args, ctx) {
    const { readdirSync } = await import("node:fs");
    const { join } = await import("node:path");
    try { return okJson({ casos: readdirSync(join(ctx.directory, process.env.FIXTURES_DIR ?? "fixtures", "reto-01", "casos")).sort() }); }
    catch (e) { return errJson(`No se pudo listar los casos: ${e instanceof Error ? e.message : String(e)}`); }
  },
});
