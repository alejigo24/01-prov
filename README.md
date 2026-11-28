# Agente de Registro como Proveedor — Reto técnico 01

Agente conversacional que lee la solicitud de registro como proveedor que envía un cliente, cruza cada campo de su plantilla con el repositorio maestro de Periferia, genera el formulario en el formato pedido (Excel o PDF; portal → valores para copiar) y arma el paquete para la firma del representante legal, pidiendo confirmación antes de cualquier envío.

## Link de prueba

- **URL:** https://01-prov-production.up.railway.app
- **Código de acceso:** `<<CODIGO_DE_ACCESO>>`
- Prompts sugeridos: `Procesa el caso co-industrias-delta y arma el paquete` (luego `confirmo` para el envío simulado), `Procesa hn-agroexport-sula con fecha 2026-09-01`, `Procesa pa-logistica-istmo`.

## Levantar en local (un comando)

Requisitos: Node 20+ (o Bun).

```bash
npm install && cp .env.example .env   # pon tu GEMINI_API_KEYS (o ANTHROPIC_API_KEY)
npm run dev                            # http://localhost:3000 (front + backend)
```

Con Docker: `docker build -t agente-proveedor . && docker run -p 3000:3000 --env-file .env agente-proveedor`.

## Verificación sin modelo

```bash
npm run demo        # = npx tsx demo.ts  (también: bun run demo.ts)
```

Ejecuta los 4 casos (más uno inexistente) llamando directamente a las herramientas con fecha de ejecución 2026-09-01: formulario, mapeo, paquete, soportes vencidos/ausentes y el envío simulado solo tras confirmación.

## Variables de entorno (`.env.example`)

| Variable | Uso |
|---|---|
| `LLM_PROVIDER` | `gemini` o `anthropic` |
| `GEMINI_API_KEYS` | Una o varias keys de Google AI Studio separadas por coma (rotan ante 429) |
| `GEMINI_MODEL` · `GEMINI_FALLBACK_MODELS` | Modelo principal (`gemini-4-hydrogen`) y respaldos ante saturación |
| `ANTHROPIC_API_KEY` · `ANTHROPIC_MODEL` | Alternativa Claude |
| `MAX_ITERACIONES` · `MAX_TOKENS_SESION` | Tope de iteraciones por turno (25) y de tokens por sesión |
| `ACCESS_CODE` | Si se define, el chat pide este código |
| `RATE_LIMIT_PER_HOUR` · `RATE_LIMIT_GLOBAL_PER_HOUR` · `SESSION_LIMIT_PER_HOUR` | Límites de uso del link público |
| `FECHA_EJECUCION` | Fecha (YYYY-MM-DD) para evaluar vigencias de soportes; por defecto, hoy |
| `PORT` | Puerto HTTP (3000) |

Las claves solo se leen de variables de entorno del backend: nunca aparecen en el repositorio, el front, los logs ni las respuestas de la API.

## API

| Método | Ruta | Cuerpo / respuesta |
|---|---|---|
| `POST` | `/api/session` | `{ provider? }` → `{ sessionId, provider, model }` |
| `POST` | `/api/chat` | `{ sessionId, message }` → `{ reply, toolCalls[], needsConfirmation, events[] }` |
| `GET` | `/api/sessions/:id` | Historial completo de la sesión (mensajes, tool calls, confirmaciones) |
| `GET` | `/api/health` | `{ ok: true, provider, model }` sin exponer claves |
| `POST` | `/api/access` | `{ code }` → cookie de acceso (solo si `ACCESS_CODE` está definido) |

## Herramientas (`src/tools/proveedor.ts`)

`proveedor_listar_casos`, `proveedor_leer_solicitud`, `proveedor_mapear_campos`, `proveedor_generar_formulario`, `proveedor_armar_paquete`, `proveedor_simular_envio`. Cada una es `{ description, args (zod), execute(args, ctx) → string JSON {ok,data|error} }` y nunca lanza.

## Estructura

```
agent/prompt.md                 comportamiento (system prompt)
src/knowledge/registro-proveedor.md  conocimiento del proceso
src/tools/proveedor.ts          herramientas proveedor_*
src/domain/proveedor.ts         solicitud, mapeo (glosario + RN1), formularios, paquete
src/llm/                        adaptador LLM: interfaz + Gemini + Claude
src/core/                       ciclo del agente, confirmaciones (CA3), contrato de tools, acceso/límites
src/server.ts                   API HTTP
public/                         front de chat
demo.ts                         verificación sin modelo
modulo/                         bonus: agente empaquetado reutilizable
```

Detalle de la solución y diseño del portal web: [SOLUCION.md](SOLUCION.md).
