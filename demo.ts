/**
 * demo.ts — verificación SIN modelo de lenguaje (PRD 6.6).
 * Ejecuta todos los casos de fixtures/reto-01/casos/ llamando directamente a las herramientas
 * de src/tools/proveedor.ts e imprime un resumen por caso. Fecha de ejecución fija para determinismo.
 *   npx tsx demo.ts        (o: bun run demo.ts)
 */
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { executeTool, type ToolResult } from "./src/core/tool.js";
import { confirmarComoUsuario } from "./src/core/confirmaciones.js";
import { tools } from "./src/tools/index.js";

const directory = process.cwd();
const outDir = join(directory, process.env.OUT_DIR ?? "out");
rmSync(outDir, { recursive: true, force: true }); // determinismo: out/ se limpia al inicio
const HOY = process.env.FECHA_EJECUCION ?? "2026-09-01";
process.env.FECHA_EJECUCION = HOY;

const ctx = { directory, sessionId: "demo" };
const call = (name: string, args: Record<string, unknown>) => executeTool(tools, `proveedor_${name}`, args, ctx);
const data = <T>(r: ToolResult) => (r.ok ? (r.data as T) : null);

interface Campo { etiqueta: string; valor: string | null; ruta: string | null; nota?: string }
interface Mapeo { llenos: Campo[]; faltantes: Campo[]; requiere_confirmacion: Campo[] }
interface Paquete { ruta: string; listo_para_firma: boolean; checklist: { bloqueos: string[]; soportes: { tipo: string; estado: string }[] } }
const resumen: Record<string, string | number>[] = [];

console.log(`Fecha de ejecución (vigencias): ${HOY}`);
const casos = data<{ casos: string[] }>(await call("listar_casos", {}))?.casos ?? [];
for (const caso of [...casos, "xx-caso-inexistente"]) {
  console.log(`\n━━ ${caso} ${"━".repeat(Math.max(4, 58 - caso.length))}`);
  const sol = await call("leer_solicitud", { caso });
  if (!sol.ok) { console.log(`  ✗ ${sol.error}`); resumen.push({ caso, formato: "—", llenos: 0, faltantes: 0, confirmar: 0, formulario: "—", listo_para_firma: "—" }); continue; }
  const s = sol.data as { pais: string; cliente: string; formato: string; campos: string[]; soportes: string[]; requiere_confirmacion: string[] };
  console.log(`  ${s.cliente} · ${s.pais} · formato ${s.formato} · ${s.campos.length} campos · soportes: ${s.soportes.join(", ")}`);
  if (s.requiere_confirmacion.length) console.log(`  ambiguos: ${s.requiere_confirmacion.join("; ")}`);

  const m = data<Mapeo>(await call("mapear_campos", { caso }));
  if (m) {
    console.log(`  llenos ${m.llenos.length} · faltantes ${m.faltantes.length} · requiere confirmación ${m.requiere_confirmacion.length}`);
    for (const f of m.faltantes) console.log(`    · faltante: ${f.etiqueta} — ${f.nota}`);
    for (const f of m.requiere_confirmacion) console.log(`    · confirmar: ${f.etiqueta} = ${f.valor} — ${f.nota}`);
  }
  const form = await call("generar_formulario", { caso });
  console.log(`  formulario: ${form.ok ? `${(form.data as { ruta: string }).ruta}${(form.data as { nota?: string }).nota ? ` (${(form.data as { nota?: string }).nota})` : ""}` : form.error}`);

  const p = data<Paquete>(await call("armar_paquete", { caso, hoy: HOY }));
  if (p) {
    console.log(`  paquete: ${p.ruta} · listo_para_firma: ${p.listo_para_firma}`);
    console.log(`  soportes: ${p.checklist.soportes.map((x) => `${x.tipo}=${x.estado}`).join(", ")}`);
    if (p.checklist.bloqueos.length) console.log(`  bloqueos: ${p.checklist.bloqueos.join("; ")}`);
  }
  // RN4: el envío solo con confirmación explícita del usuario
  if (p) { // RN4: cualquier envío exige confirmación explícita del usuario
    const sin = await call("simular_envio", { caso, confirmado: true });
    console.log(`  · simular_envio(confirmado=true) sin confirmación del usuario → ${sin.ok ? "¡enviado!" : `rechazado ✓ (${sin.error})`}`);
    console.log(`  👤 usuario: "Confirmo el envío de ${caso}"`);
    confirmarComoUsuario("demo", caso);
    const env = await call("simular_envio", { caso, confirmado: true });
    console.log(`  envío: ${env.ok ? (env.data as { ruta: string }).ruta : env.error}`);
  }
  resumen.push({ caso, formato: s.formato, llenos: m?.llenos.length ?? 0, faltantes: m?.faltantes.length ?? 0, confirmar: m?.requiere_confirmacion.length ?? 0, formulario: form.ok ? (form.data as { ruta: string }).ruta.split("/").pop() ?? "" : "error", listo_para_firma: p ? String(p.listo_para_firma) : "—" });
}

console.log("\n━━ Resumen ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
console.table(resumen);
console.log("\nout/co-industrias-delta/paquete/borrador-correo.md (sin datos bancarios, RN2):\n" + readFileSync(join(outDir, "co-industrias-delta", "paquete", "borrador-correo.md"), "utf8"));

const { piezasModulo } = await import("./scripts/build-modulo.js");
const divergentes = Object.entries(piezasModulo()).filter(([ruta, c]) => { try { return readFileSync(join(directory, ruta), "utf8").replace(/\r\n/g, "\n") !== c; } catch { return true; } }).map(([r]) => r);
console.log(divergentes.length ? `✗ modulo/ desactualizado: ${divergentes.join(", ")}` : "✓ modulo/ coincide con agent/prompt.md, src/knowledge y src/tools");
