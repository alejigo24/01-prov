import { z } from "zod";
import { appendFileSync } from "node:fs";
import { defineTool } from "../core/tool.js";
import { out } from "../data/paths.js";
import { norm } from "../data/io.js";
import { cargarCaso, listarCasos, mapearCampos } from "../domain/casos.js";
import { datosPeriferia, soportes, validarNit, verificarSoporte } from "../domain/repositorio.js";
import { armarPaquete, generarExcel, generarPdf } from "../domain/formularios.js";

const CasoId = z.string().min(1).describe("Id de la carpeta del caso, p.ej. 'co-industrias-delta'");
const Manuales = z.record(z.string(), z.string()).optional().describe("Valores para etiquetas sin dato, SOLO si el usuario los dio explícitamente. Clave = etiqueta exacta del cliente.");
const auditar = (evento: string, data: Record<string, unknown>) => appendFileSync(out("auditoria.jsonl"), JSON.stringify({ ts: new Date().toISOString(), evento, ...data }) + "\n");
const rel = (abs: string) => "/out/" + abs.replace(/\\/g, "/").split("/out/").pop()!.replace(/^out\//, "");

const verificar = (id: string) => cargarCaso(id).soportesRequeridos.map((s) => verificarSoporte(s.tipo, s.vigenciaMaximaDias));

export const listarCasosTool = defineTool({
  name: "listar_casos",
  description: "Lista las solicitudes de registro de proveedor de los clientes: cliente, país, formato (excel/pdf), número de campos y soportes pedidos y fecha límite.",
  schema: z.object({}),
  run: () => listarCasos().map((id) => { const c = cargarCaso(id); return { id, cliente: c.cliente, pais: c.pais, formato: c.formato, campos: c.campos.length, soportes: c.soportesRequeridos.map((s) => s.tipo), fecha_limite: c.fechaLimite, plantilla: !!c.plantillaArchivo }; }),
});

export const leerCaso = defineTool({
  name: "leer_caso",
  description: "Devuelve la solicitud completa del cliente: campos (etiquetas y celda/campo destino), soportes requeridos con su vigencia máxima y datos de contacto.",
  schema: z.object({ caso: CasoId }),
  run: ({ caso }) => { const { raw, ...c } = cargarCaso(caso); return c; },
});

export const consultarRepositorio = defineTool({
  name: "consultar_repositorio",
  description: "Consulta el repositorio maestro de Periferia: datos corporativos (claves maestras aplanadas) e índice de soportes. 'buscar' filtra claves o valores por texto. Incluye validación del dígito de verificación del NIT.",
  schema: z.object({ buscar: z.string().optional() }),
  run: ({ buscar }) => {
    const d = datosPeriferia();
    const datos = buscar ? Object.fromEntries(Object.entries(d).filter(([k, v]) => norm(k + " " + v).includes(norm(buscar)))) : d;
    return { datos, soportes: soportes().map(({ ruta, ...s }) => s), nit: validarNit() };
  },
});

export const mapearCamposTool = defineTool({
  name: "mapear_campos",
  description: "Mapea cada etiqueta del formulario del cliente a una clave maestra usando el glosario de sinónimos (GLOSARIO=1.0, CLAVE_DIRECTA=0.9, APROXIMADO≤0.8, MANUAL) y trae el valor del repositorio. Señala faltantes y mapeos aproximados que hay que verificar.",
  schema: z.object({ caso: CasoId, valores_manuales: Manuales }),
  run: ({ caso, valores_manuales }) => {
    const m = mapearCampos(cargarCaso(caso), valores_manuales);
    return { total: m.length, completos: m.filter((x) => !x.faltante).length, faltantes: m.filter((x) => x.faltante).map((x) => x.etiqueta), aproximados: m.filter((x) => x.metodo === "APROXIMADO").map((x) => `${x.etiqueta} → ${x.clave}`), mapeo: m };
  },
});

export const verificarSoportes = defineTool({
  name: "verificar_soportes",
  description: "Verifica disponibilidad y vigencia de cada soporte requerido (Cámara de Comercio, RUT, certificación bancaria, estados financieros, parafiscales…) aplicando la regla más estricta entre la vigencia exigida por el cliente y la del documento. Estados: VIGENTE, POR_VENCER (≤5 días), VENCIDO, NO_DISPONIBLE.",
  schema: z.object({ caso: CasoId }),
  run: ({ caso }) => { const v = verificar(caso); return { ok: v.every((x) => x.vigente), soportes: v }; },
});

export const generarFormulario = defineTool({
  name: "generar_formulario",
  description: "Genera el formulario diligenciado (Excel o PDF según el cliente; usa su plantilla si existe) como BORRADOR para revisión. Los campos sin dato quedan como 'PENDIENTE' resaltado. No envía nada.",
  schema: z.object({ caso: CasoId, valores_manuales: Manuales }),
  run: async ({ caso, valores_manuales }) => {
    const c = cargarCaso(caso); const m = mapearCampos(c, valores_manuales);
    const f = c.formato === "excel" ? await generarExcel(c, m) : await generarPdf(c, m);
    auditar("formulario_generado", { caso, faltantes: m.filter((x) => x.faltante).length });
    return { archivo: rel(f), formato: c.formato, usa_plantilla_cliente: !!c.plantillaArchivo, pendientes: m.filter((x) => x.faltante).map((x) => x.etiqueta) };
  },
});

async function preparar(caso: string, valores_manuales?: Record<string, string>, justificacion?: string) {
  const c = cargarCaso(caso); const m = mapearCampos(c, valores_manuales); const v = verificar(caso);
  const bloqueos = [...m.filter((x) => x.faltante).map((x) => `campo "${x.etiqueta}" sin dato`), ...v.filter((x) => !x.vigente).map((x) => `soporte ${x.tipo} ${x.estado}`)];
  return { c, m, v, bloqueos, requiereJustificacion: bloqueos.length > 0 && !justificacion?.trim() };
}

export const armarPaqueteTool = defineTool({
  name: "armar_paquete",
  description: "Arma el paquete final para firma del representante legal: formulario diligenciado + soportes vigentes + checklist, en carpeta y .zip. Si hay campos sin dato o soportes vencidos/no disponibles, exige 'justificacion_observaciones' y el paquete queda CON_OBSERVACIONES.",
  schema: z.object({ caso: CasoId, valores_manuales: Manuales, justificacion_observaciones: z.string().max(1000).optional() }),
  requiresConfirmation: true,
  confirmationSummary: ({ caso, valores_manuales, justificacion_observaciones }) => {
    const c = cargarCaso(caso); const m = mapearCampos(c, valores_manuales); const v = verificar(caso);
    const pend = m.filter((x) => x.faltante); const venc = v.filter((x) => !x.vigente);
    return `Armar paquete para firma · **${c.cliente}** (${c.formato.toUpperCase()})\n- Campos: ${m.length - pend.length}/${m.length} con dato${pend.length ? ` · pendientes: ${pend.map((x) => x.etiqueta).join(", ")}` : ""}\n- Soportes: ${v.length - venc.length}/${v.length} vigentes${venc.length ? ` · ⚠ ${venc.map((x) => `${x.tipo} (${x.estado})`).join(", ")}` : ""}${justificacion_observaciones ? `\n- Justificación: ${justificacion_observaciones}` : pend.length || venc.length ? "\n- ⚠ Sin justificación: la herramienta lo rechazará" : ""}`;
  },
  run: async ({ caso, valores_manuales, justificacion_observaciones }) => {
    const p = await preparar(caso, valores_manuales, justificacion_observaciones);
    if (p.requiereJustificacion) throw new Error(`No se puede armar el paquete limpio: ${p.bloqueos.join("; ")}. Completa los datos / renueva los soportes, o envía 'justificacion_observaciones' para armarlo CON_OBSERVACIONES.`);
    const f = p.c.formato === "excel" ? await generarExcel(p.c, p.m) : await generarPdf(p.c, p.m);
    const r = await armarPaquete(p.c, p.m, p.v, f, justificacion_observaciones);
    auditar("paquete_armado", { caso, estado: r.estado, observaciones: r.observaciones.length });
    return r;
  },
});

export const redactarCorreoEnvio = defineTool({
  name: "redactar_correo_envio",
  description: "Genera el BORRADOR del correo de envío del paquete al cliente (para después de la firma) o, si hay pendientes, el correo interno solicitando los datos/soportes faltantes. No envía.",
  schema: z.object({ caso: CasoId }),
  run: async ({ caso }) => {
    const p = await preparar(caso);
    const d = datosPeriferia();
    if (p.bloqueos.length) return { para: "equipo interno (Jurídica / Tesorería / Contabilidad)", asunto: `Pendientes para registro como proveedor en ${p.c.cliente}`, cuerpo: `Hola equipo,\n\nPara completar el registro como proveedor en ${p.c.cliente} (fecha límite ${p.c.fechaLimite ?? "—"}) necesitamos:\n${p.bloqueos.map((b) => `- ${b}`).join("\n")}\n\nGracias.`, enviado: false };
    return { para: p.c.contactoCliente ?? `Compras ${p.c.cliente}`, asunto: `Documentos de registro de proveedor — ${d.razon_social}`, cuerpo: `Buen día,\n\nAdjuntamos el formulario de registro de proveedor diligenciado y firmado, junto con los soportes solicitados (${p.v.map((v) => v.tipo).join(", ")}).\n\nQuedamos atentos a cualquier inquietud.\n\nCordialmente,\n${d.contacto_comercial_nombre ?? ""}\n${d.razon_social}`, enviado: false, nota: "Enviar solo después de la firma del representante legal." };
  },
});

export const proveedorTools = [listarCasosTool, leerCaso, consultarRepositorio, mapearCamposTool, verificarSoportes, generarFormulario, armarPaqueteTool, redactarCorreoEnvio];
