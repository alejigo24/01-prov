/**
 * demo.ts — Verificación determinista SIN modelo de lenguaje.
 * Procesa los 4 casos llamando directamente a las herramientas: mapeo por glosario,
 * vigencia de soportes, generación del formulario (Excel/PDF) y armado del paquete.
 *
 *   npx tsx demo.ts          npx tsx demo.ts --json
 */
import "./src/core/env.js";
import { executeTool } from "./src/core/tool.js";
import { tools } from "./src/tools/index.js";

const JSON_OUT = process.argv.includes("--json");
const log = (...a: unknown[]) => { if (!JSON_OUT) console.log(...a); };
const call = async <T = any>(name: string, input: unknown = {}): Promise<T> => {
  const r = await executeTool(tools, name, input);
  if (!r.ok) throw new Error(r.error);
  return r.data as T;
};

const repo = await call("consultar_repositorio");
log(`\n🏢 ${repo.datos.razon_social} · NIT ${repo.nit.nit}-${repo.nit.dv} (DV calculado ${repo.nit.dvCalculado} ${repo.nit.ok ? "✓" : "✗ NO COINCIDE"}) · fecha de referencia ${process.env.FECHA_REFERENCIA}`);
const casos = await call<any[]>("listar_casos");
log(`📥 ${casos.length} solicitudes de clientes\n`);
const resultados: any[] = [];

for (const c of casos) {
  log(`── ${c.id} · ${c.cliente} (${c.pais}) · ${c.formato.toUpperCase()}${c.plantilla ? " con plantilla del cliente" : ""}`);
  const mp = await call("mapear_campos", { caso: c.id });
  for (const m of mp.mapeo) log(`   ${m.faltante ? "✗" : "✓"} ${m.etiqueta.padEnd(36)} → ${(m.clave ?? "—").padEnd(28)} ${m.metodo.padEnd(13)} ${String(m.valor ?? "").slice(0, 40)}`);
  const vs = await call("verificar_soportes", { caso: c.id });
  for (const s of vs.soportes) log(`   📎 ${s.tipo.padEnd(24)} ${s.estado.padEnd(14)} ${s.detalle}`);
  const form = await call("generar_formulario", { caso: c.id });
  log(`   📝 Formulario: ${form.archivo}${form.pendientes.length ? ` (pendientes: ${form.pendientes.length})` : ""}`);

  // Decisión humana simulada: paquete limpio si no hay bloqueos; si los hay, se prueba que la herramienta lo impide
  let paquete: any;
  const intento = await executeTool(tools, "armar_paquete", { caso: c.id });
  if (intento.ok) paquete = intento.data;
  else {
    log(`   ⛔ Paquete limpio bloqueado: ${intento.error.split(".")[0]}`);
    paquete = await call("armar_paquete", { caso: c.id, justificacion_observaciones: "Se envía a revisión interna; pendientes en gestión con Jurídica/Tesorería." });
  }
  log(`   📦 ${paquete.estado} · ${paquete.zip} · ${paquete.archivos.length} archivos\n`);
  resultados.push({ caso: c.id, formato: c.formato, campos: `${mp.completos}/${mp.total}`, aproximados: mp.aproximados.length, soportes_vencidos: vs.soportes.filter((s: any) => !s.vigente).map((s: any) => s.tipo).join(",") || "—", estado: paquete.estado });
}

const inval = await executeTool(tools, "mapear_campos", { caso: "" });
log(`🛡  Entrada inválida rechazada por zod: ${!inval.ok}`);
const manual = await call("mapear_campos", { caso: "hn-agroexport-sula", valores_manuales: { "Licencia de operación municipal": "LOM-2026-5521", "Póliza de responsabilidad civil": "RC-889911 Seguros Sura" } });
log(`✍  Con valores manuales del usuario, hn-agroexport-sula queda ${manual.completos}/${manual.total}\n`);
if (JSON_OUT) console.log(JSON.stringify(resultados, null, 2)); else console.table(resultados);
