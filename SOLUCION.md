# SOLUCIÓN — Reto 01 · Agente conversacional "Registro como Proveedor"

- **Link de prueba:** https://01-prov-production.up.railway.app (código de acceso en el [README](README.md))
- **Repositorio:** https://github.com/alejigo24/01-prov
- **Verificación sin modelo:** `npm install && npm run demo`

---

## 1. Problema en una frase

Cada cliente pide a Periferia registrarse como proveedor con su propio formulario (Excel, PDF o portal) y el **área administrativa** transcribe a mano los mismos datos del repositorio maestro y persigue soportes vencidos, lo que retrasa el alta y por tanto la **facturación** del área comercial.

## 2. Arquitectura

```
┌───────────────────────┐   HTTP (JSON)   ┌──────────────────────────────────────────────────────┐
│ Front: public/        │ ──────────────▶ │ Backend: src/server.ts (Hono, Node 20+)              │
│ - historial del chat  │ ◀────────────── │  ├─ src/core/agent.ts   ciclo del agente (tope 25)   │
│ - tarjeta por tool    │                 │  ├─ src/llm/            adaptador LLM (interfaz +    │
│   call (args/result)  │                 │  │                      Gemini + Claude)             │
│ - tarjeta naranja de  │                 │  ├─ src/core/confirmaciones.ts  RN4 (doble barrera)  │
│   confirmación        │                 │  ├─ src/core/guard.ts   código de acceso + límites   │
└───────────────────────┘                 │  └─ src/tools/proveedor.ts  herramientas proveedor_* │
                                          │        └─ src/domain/proveedor.ts  solicitud, mapeo, │
                                          │           formularios xlsx/pdf/portal, paquete       │
                                          └──────────┬─────────────────────────┬────────────────┘
                                                     │                         │
                                        fixtures/reto-01 (solo lectura)   out/<caso>/ (escritura)
                                                                          ├─ formulario.xlsx | .pdf | valores-portal.md
                                                                          ├─ paquete/ (formulario, soportes,
                                                                          │   checklist.md, borrador-correo.md)
                                                                          ├─ ENVIO-SIMULADO.md (solo con confirmación)
                                                                          └─ log.jsonl
```

| Qué | Dónde |
|---|---|
| **Comportamiento** | `agent/prompt.md` |
| **Conocimiento** (glosario, RN1–RN5, soportes, formatos) | `src/knowledge/registro-proveedor.md` (se concatena al system prompt) |
| **Ejecución** | `src/tools/proveedor.ts` → `src/domain/proveedor.ts` |

API: `POST /api/session`, `POST /api/chat` → `{ reply, toolCalls[], needsConfirmation, events[] }`, `GET /api/sessions/:id`, `GET /api/health` → `{ ok, provider, model }`.

## 3. Ciclo del agente

Bucle modelo → herramientas → modelo (`src/core/agent.ts`) con **tope de 25 iteraciones** y **tope de tokens por sesión**; argumentos validados con zod; herramientas que devuelven `{ ok, data | error }` y nunca lanzan; cada llamada visible en el chat, en `GET /api/sessions/:id`, en `out/log.jsonl` y en `out/<caso>/log.jsonl` (RN5). Errores del proveedor LLM en lenguaje claro sin matar la sesión.

**Confirmación humana (RN4):** al armar el paquete, el caso queda pendiente de confirmación de envío y el agente termina el turno preguntando si confirma el envío (el front muestra la tarjeta naranja). Solo el siguiente mensaje del usuario confirma; `proveedor_simular_envio(confirmado=true)` verifica en el servidor que esa confirmación existió; si el paquete no está listo para firma, el envío simulado deja constancia de lo pendiente (PRD §11).

## 4. Elección del modelo

Gemini `gemini-4-hydrogen` (tier gratuito de AI Studio), con respaldo automático a `gemini-3.5-flash-lite` / `gemini-3.8-flash` y rotación de keys ante 429; Claude (`claude-opus-5-5`) seleccionable en el chat. El mapeo, la generación de formularios y la revisión de soportes son deterministas: el modelo orquesta y explica.

| Modelo | USD / 1M tokens | Por caso (≈ 14k entrada · 1,5k salida) | 200 casos/mes |
|---|---|---|---|
| gemini-4-hydrogen (tier gratuito, el configurado) | 0 · 0 | $0 (con límites de tasa) | $0 |
| gemini-4-hydrogen (tier pago) | 1,50 · 7,50 | ≈ $0,03 | ≈ $6 |
| gemini-3.5-flash-lite (tier pago) | 0,30 · 2,50 | ≈ $0,008 | ≈ $1,6 |
| Claude Opus 5.5 | 4 · 20 | ≈ $0,09 | ≈ $18 |

**Resultado de `demo.ts`** (fecha de ejecución 2026-09-01):

| Caso | Formato | Llenos | Faltantes | Confirmar | Listo para firma | Por qué |
|---|---|---|---|---|---|---|
| co-industrias-delta | xlsx | 17 | 0 | 0 | ✅ | Todo en el maestro; envío solo tras confirmar |
| ec-corp-andina | pdf | 13 | 1 (N.º contribuyente especial) | 1 (RUC → identificador extranjero) | ⛔ | Falta `certificado_cumplimiento_tributario` |
| hn-agroexport-sula | xlsx | 9 | 1 (Referencias comerciales) | 1 (RTN) | ⛔ | `parafiscales` vencido (2026-08-31) |
| pa-logistica-istmo | portal | 8 | 0 | 1 (RUC → identificador extranjero) | ✅ | Formato no soportado → `valores-portal.md` con los 9 campos de su plantilla (incluye los bancarios que pidió) |

## 5. Diseño del portal web (formato "portal con usuario y contraseña")

- **Estrategia:** un **navegador controlado por el agente** (Playwright en un servicio aparte, o el navegador del usuario mediante una extensión) que abre el portal, espera a que la persona inicie sesión, y luego **rellena los campos** con los valores ya validados (`valores-portal.md`), mapeando etiqueta del portal → campo con el mismo glosario. Para portales repetidos se guarda un "perfil de portal" (selectores por etiqueta, no por posición). Descarté RPA de escritorio (frágil y caro de mantener) y llamar APIs internas no documentadas del portal (rompe términos de uso).
- **Límites:** CAPTCHA y MFA → **no se automatizan**: los resuelve la persona. Cambios de layout → los selectores por etiqueta + validación posterior (leer de vuelta lo escrito) detectan diferencias y el agente se detiene y avisa. Cargas de archivos: el agente prepara los soportes; la persona los adjunta si el portal lo exige.
- **Credenciales:** nunca en el repositorio, en el prompt ni en los logs. Las **ingresa la persona** directamente en el portal (o vienen de su gestor de contraseñas). El agente nunca las ve; los logs registran solo "inicio de sesión manual completado".
- **Reparto de tareas:** el **agente** abre el portal, rellena y verifica campos, y resume lo que falta; el **humano** ingresa credenciales/MFA, revisa lo diligenciado y **hace clic en "Enviar"**. Sin confirmación explícita no se envía nada (RN4).

## 6. Decisiones y trade-offs

| Decisión | Alternativa descartada | Por qué |
|---|---|---|
| Mapeo **determinista** con el glosario; aproximados por similitud (Dice) y < 0.8 → confirmación | Que el modelo "entienda" cada etiqueta | Trazable (ruta del dato en el maestro), reproducible y sin valores inventados. |
| Las herramientas **recalculan** el mapeo desde el maestro aunque reciban `mapeo` | Generar el formulario con el `mapeo` que manda el modelo | El modelo no puede colar un valor que no esté en el maestro. |
| Excel **generado** con las celdas exactas de `plantilla-celdas.json` | Exigir el .xlsx original del cliente | Los fixtures traen la plantilla como JSON; con el .xlsx real se escribiría sobre él (mismo código de celdas). |
| PDF **generado** con pdf-lib en el orden de la plantilla | Rellenar un AcroForm | El PRD lo acepta (P1) y no hay PDF original en los fixtures. |
| Envío **simulado** con doble barrera (confirmación del usuario registrada en el servidor; si el paquete no está listo, el envío deja constancia de lo pendiente) | Botón que envía directo | RN4 exige confirmación del usuario en el turno anterior; el modelo no puede auto-confirmarse. |

### Dependencias y por qué

| Dependencia | Para qué / alternativa descartada |
|---|---|
| `zod` | Obligatorio por el PRD: esquemas de argumentos de herramientas, del paquete/payload y validación antes de ejecutar. |
| `hono + @hono/node-server` | Servidor HTTP mínimo (≈ 15 kB), tipado, con middleware para el código de acceso y límites; corre igual en Node y Bun. Descartado Express (más pesado, sin tipos nativos) y Next.js (innecesario para una API + HTML plano). |
| `@google/genai` | SDK oficial de Gemini (proveedor por defecto, tier gratuito): function calling y manejo de errores tipados (429/503) para rotar keys y modelos. |
| `@anthropic-ai/sdk` | SDK oficial de Claude, proveedor alternativo seleccionable; demuestra que el adaptador `src/llm/` desacopla el proveedor del ciclo. |
| `tsx + typescript` | Ejecutar TypeScript sin paso de compilación (`npm run dev`, `npm run demo`) y `tsc --noEmit` para verificar tipos en modo estricto. |
| `exceljs` | Escribir `formulario.xlsx` en la hoja y celda exactas de la plantilla (HU-3 P0), conservando formato si se usa el archivo original. |
| `pdf-lib` | Generar `formulario.pdf` (HU-3 P1) sin dependencias nativas. |

Sin base de datos ni frameworks de agentes: el ciclo del agente son ~150 líneas propias en `src/core/agent.ts`, para poder explicar cada línea.

## 7. Supuestos

- **Fecha de ejecución** para vigencias: argumento `hoy` de `proveedor_armar_paquete`, o `FECHA_EJECUCION` (configurada en 2026-09-01 en el despliegue, periodo de los fixtures), o la fecha del sistema. `proveedor_simular_envio` reutiliza la fecha con la que se armó el paquete. La demo usa 2026-09-01 para ser determinista.
- Confirmación de envío: "envía", "sí", "confirmo", "procede"… al inicio del mensaje (PRD §11); una pregunta no confirma.
- Los soportes del repositorio son de Periferia (emitidos en CO) y se aceptan para clientes de otros países; la equivalencia legal (p. ej. "constancia de pago de obligaciones laborales" = parafiscales) la confirma la persona.
- Portal: se usan los campos que el cliente compartió en `plantilla-campos.json`; si un portal no trae lista, se proponen los campos estándar de un alta (razón social, identificación tributaria, dirección, teléfono, correo, representante legal).
- `País` se llena con el código del maestro (`CO`).
- Un campo con requiere_confirmacion **no** bloquea "listo para firma" (solo soportes vencidos/ausentes lo bloquean, RN3), pero aparece en el checklist.

## 8. Cobertura

| HU | Estado | Notas / qué falta para producción |
|---|---|---|
| HU-1 Leer solicitud | ✅ | País, formato, campos, soportes, ambiguos con equivalente del país. |
| HU-2 Mapear | ✅ | lleno / faltante / requiere_confirmacion con ruta y nota. |
| HU-3 Formulario | ✅ xlsx (P0) · ✅ pdf (P1) · ✅ portal → valores (P2) | Producción: escribir sobre el .xlsx/AcroForm original del cliente. |
| HU-4 Paquete | ✅ | Formulario, soportes, checklist, borrador sin datos bancarios, envío simulado con confirmación. |
| HU-5 Errores | ✅ | Caso inexistente / plantilla corrupta → mensaje claro; el resto sigue. |
| Front / API / ciclo | ✅ | Tool calls visibles, confirmación resaltada, `/api/sessions/:id`, topes. |
| Bonus `modulo/` | ✅ | Generado de las mismas fuentes; demo.ts verifica que no diverja. |

## 9. Uso de IA

- **Asistente:** Claude Code (Claude Opus 5.5) como par de programación.
- **Revisión independiente:** Antigravity (agente de IA de Google) para auditar la calidad del código y el cumplimiento frente al PRD, por separado del asistente que construyó: ejecutó typecheck, `demo.ts`, revisión de fixtures, historial Git y pruebas contra el link desplegado. Sus hallazgos se verificaron uno a uno; los válidos se corrigieron (confirmación explícita más estricta, registro de intentos bloqueados/pendientes, textos del dominio en el front, rutas del módulo, justificación de dependencias, casos borde) y quedan en el historial de commits.
- **Antes de la prueba** (solo con los PDF de instrucciones): base propia del agente (ciclo, adaptadores LLM, chat, despliegue, protección). Visible en el historial.
- **Durante la prueba:** se reutilizó el núcleo ya adaptado al PRD en el reto 03 y se escribieron con la IA el mapeo con glosario y RN1, los formularios xlsx/pdf/portal, el paquete (RN2–RN4), la demo, esta documentación y el módulo.
- **Descartado:** (1) el mapeo de la base preparada con categorías propias (GLOSARIO/APROXIMADO/MANUAL…) → reemplazado por los tres estados del PRD; (2) confirmación por botón que ejecutaba la acción (no cumple RN4); (3) incluir datos bancarios en el resumen del correo (viola RN2).

## 10. Riesgos de producción y mitigación

| Riesgo | Mitigación |
|---|---|
| Plantillas reales con celdas combinadas, validaciones o macros | Escribir sobre el archivo original con exceljs preservando formato; validar leyendo de vuelta. |
| Glosario incompleto | Los aproximados van a confirmación y cada confirmación humana alimenta el glosario. |
| Soportes vencidos no detectados | Vigencias en el índice + alerta previa (p. ej. cámara de comercio a 30 días). |
| Datos sensibles (bancarios, cédula) | Solo si la plantilla los pide; nunca en el correo; acceso con SSO en producción. |
| Portales con CAPTCHA/MFA/cambios | Humano en el bucle para credenciales y envío; selectores por etiqueta y verificación. |
| Abuso del link / gasto de la clave | Código de acceso, límites por IP y global, topes de iteraciones y tokens. |
| Datos de la empresa en un LLM de tier gratuito | Tier pago / Vertex AI o Claude con acuerdo empresarial. |
