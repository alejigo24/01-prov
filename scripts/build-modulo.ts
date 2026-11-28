/**
 * Genera modulo/ (bonus PRD 9.4) a partir de las MISMAS fuentes que usa la app:
 *   agent/prompt.md                  → modulo/agent.md (frontmatter + system prompt)
 *   src/knowledge/registro-proveedor.md  → modulo/skill/registro-proveedor/SKILL.md
 *   src/tools/proveedor.ts                  → modulo/tools/proveedor.ts (re-export, no copia)
 *   npx tsx scripts/build-modulo.ts           genera
 *   npx tsx scripts/build-modulo.ts --check   falla si modulo/ quedó desactualizado (lo usa demo.ts)
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const root = process.cwd();
const leer = (p: string) => readFileSync(join(root, p), "utf8").replace(/\r\n/g, "\n");

export function piezasModulo(): Record<string, string> {
  return {
    "modulo/agent.md": `---
description: Agente de registro como proveedor — lee la solicitud del cliente, mapea los campos al maestro de Periferia, genera el formulario (xlsx/pdf) y arma el paquete para firma con confirmación humana.
mode: primary
permission:
  edit: deny
  bash: deny
---

${leer("agent/prompt.md")}`,
    "modulo/skill/registro-proveedor/SKILL.md": `---
name: registro-proveedor
description: Conocimiento del proceso de registro de Periferia como proveedor (glosario, identificador tributario por país, soportes y vigencias, reglas RN1–RN5). Úsalo al llenar formularios de clientes.
---

${leer("src/knowledge/registro-proveedor.md")}`,
    "modulo/tools/proveedor.ts": `/**
 * Herramientas del agente, importables sin el servidor.
 * Es un re-export de src/tools/proveedor.ts: la app y el módulo usan exactamente el mismo código.
 * Cada export es { description, args (zod), execute(args, ctx) → string JSON }.
 */
export * from "../../src/tools/proveedor.js";
`,
  };
}

if (process.argv[1]?.includes("build-modulo")) {
  const check = process.argv.includes("--check");
  let desactualizado = false;
  for (const [ruta, contenido] of Object.entries(piezasModulo())) {
    const f = join(root, ruta);
    const actual = existsSync(f) ? readFileSync(f, "utf8").replace(/\r\n/g, "\n") : null;
    if (actual === contenido) continue;
    desactualizado = true;
    if (!check) { mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, contenido); console.log(`✓ ${ruta}`); }
    else console.log(`✗ ${ruta} desactualizado (npx tsx scripts/build-modulo.ts)`);
  }
  if (check && desactualizado) process.exit(1);
  if (!desactualizado) console.log("modulo/ al día con agent/prompt.md, src/knowledge y src/tools");
}
