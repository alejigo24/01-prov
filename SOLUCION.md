# SOLUCIÓN — Reto 1: Agente de Registro de Proveedor

> Agente conversacional en TypeScript (Node 20+) que lee las solicitudes de registro de proveedor de los clientes, cruza cada campo con el repositorio maestro de Periferia mediante un glosario de sinónimos, verifica la vigencia de los soportes, diligencia el formulario (Excel o PDF, sobre la plantilla del cliente cuando existe) y arma el paquete listo para la firma del representante legal.

- **URL pública:** `<<pegar URL de Railway>>`
- **Repositorio:** `<<pegar URL de GitHub>>`
- **Verificación sin LLM:** `npm run demo`

---

## 1. Arquitectura

```
Frontend (public/index.html)  chat · tool calls · tarjeta de confirmación · costo · enlaces a /out
        │  /api/chat  /api/confirm
Backend Hono (src/server.ts)
  ├─ src/core/agent.ts        ciclo del agente (Claude) + pausa human-in-the-loop
  ├─ src/core/tool.ts         herramientas zod → JSON Schema, validación de entrada
  ├─ agent/prompt.md          system prompt
  ├─ src/tools/proveedor.ts   8 herramientas tipadas
  └─ src/domain/
       casos.ts               lectura de solicitudes/plantillas + mapeo con glosario
       repositorio.ts         datos corporativos aplanados, DV del NIT, soportes y vigencias
       formularios.ts         Excel (exceljs) · PDF AcroForm/generado (pdf-lib) · paquete .zip (jszip)
fixtures/reto-01/             casos/ · repositorio/ (datos + soportes + índice) · glosario-campos.json
out/formularios/  out/paquetes/  out/auditoria.jsonl
```

**Principio:** el LLM conversa, prioriza y explica; mapeo, vigencias, generación de archivos y armado del paquete son deterministas. Armar el paquete para firma exige **confirmación humana**, y la herramienta vuelve a validar que no haya pendientes (o que exista una justificación explícita).

## 2. Ciclo del agente

1. `POST /api/chat` → Claude `claude-opus-5-5` (thinking adaptativo, system prompt en caché) o Gemini, según el proveedor elegido, con las 8 herramientas.
2. Las lecturas y los borradores (`leer_caso`, `mapear_campos`, `verificar_soportes`, `generar_formulario`, `redactar_correo_envio`…) se ejecutan directamente.
3. `armar_paquete` pausa el ciclo y el chat muestra una tarjeta con campos completos/pendientes, soportes vencidos y justificación.
4. `POST /api/confirm` → se ejecuta o se informa el rechazo al modelo. Límite de 15 iteraciones, costo visible y errores de API controlados.

## 3. Mapeo de campos con el glosario

| Método | Confianza | Cuándo |
|---|---|---|
| GLOSARIO | 1,0 | La etiqueta normalizada (sin tildes, mayúsculas ni signos) coincide con un sinónimo |
| CLAVE_DIRECTA | 0,9 | Coincide con el nombre de una clave maestra |
| APROXIMADO | ≤ 0,8 | Similitud de tokens (Jaccard ≥ 0,5) con una clave o sinónimo → "verificar" |
| MANUAL | 1,0 | Valor dado explícitamente por el usuario en el chat |
| SIN_MAPEO | 0 | No hay equivalencia → se pide el dato, nunca se inventa |

- El repositorio se **aplana** (`representante_legal.nombre` → `representante_legal_nombre`, `cuenta_bancaria.banco` → `banco`) y se agregan derivados (`nit_completo`, `dv` calculado si falta).
- **NIT:** se valida el dígito de verificación con el algoritmo de la DIAN (pesos 3, 7, 13, 17, 19…).
- El glosario se acepta en tres formatos (`{clave:[sinónimos]}`, `[{clave, sinonimos}]` o `{sinónimo: clave}`).

## 4. Soportes y vigencias

- Índice de vigencias → por soporte: archivo, fecha de expedición, vigencia en días y periodo.
- **Regla:** la antigüedad máxima la define el cliente; si no la define, se usa la del índice. `VIGENCIA_REGLA=estricta` aplica la más estricta de las dos (configurable según el PRD).
- Estados: **VIGENTE**, **POR_VENCER** (≤ 5 días), **VENCIDO** y **NO_DISPONIBLE** (no indexado o archivo inexistente).
- Fecha de referencia fija (`FECHA_REFERENCIA`) para resultados reproducibles.

## 5. Formularios y paquete

- **Excel:** si el cliente entrega `plantilla.xlsx`, se escribe sobre ella conservando su formato; si no, se crea la hoja con etiqueta a la izquierda y valor en la celda pedida. Los pendientes quedan como "PENDIENTE" resaltado en amarillo.
- **PDF:** si la plantilla tiene campos AcroForm, se llenan por nombre (quedan editables); si no, se genera un PDF limpio con la tabla etiqueta/valor y el bloque de firma del representante legal.
- **Paquete** (`out/paquetes/<caso>/` + `.zip`): formulario + soportes numerados + `LEEME-checklist.md` (estado, contenido, tabla de vigencias, observaciones y justificación). Estado **LISTO_PARA_FIRMA** o **CON_OBSERVACIONES**.

## 6. Resultado de `demo.ts`

| Caso | Formato | Campos | Hallazgos | Estado |
|---|---|---|---|---|
| co-industrias-delta | Excel (plantilla del cliente) | 17/17 | Cámara de Comercio 50 días > 30 → vencida; parafiscales por vencer | CON_OBSERVACIONES |
| ec-corpandina | PDF (AcroForm del cliente) | 12/12 | — | LISTO_PARA_FIRMA |
| hn-agroexport-sula | Excel (sin plantilla) | 12/14 | Licencia municipal y póliza RC sin dato; póliza no disponible | CON_OBSERVACIONES |
| pa-logistica-istmo | PDF (generado) | 13/13 | 1 campo aproximado; Cámara de Comercio vencida | CON_OBSERVACIONES |

> `<<actualizar con la salida real sobre los fixtures oficiales>>`

También prueba: que el paquete limpio se bloquea si hay pendientes, que zod rechaza entradas inválidas y que los valores manuales completan los campos faltantes (14/14).

## 7. Decisiones de diseño

- **Lógica en código, no en el prompt:** mapeo, vigencias y archivos son reproducibles y auditables; el LLM aporta conversación, priorización y redacción.
- **Nunca inventar datos corporativos:** cada valor viene del repositorio o de un humano, con su método y confianza visibles.
- **Respetar la plantilla del cliente:** formularios que se ven como los espera el cliente, lo que reduce rechazos.
- **El paquete se arma con confirmación** y re-validación; firmar es siempre un acto humano del representante legal.
- **Adaptadores tolerantes** (`pick`, detección de archivos por patrón): absorben variaciones de nombres y formatos en los fixtures oficiales.
- **Auditoría** en `out/auditoria.jsonl`.

## 8. Análisis de costos del modelo

Supuestos por caso procesado en chat: ~5 llamadas, ~8.000 tokens de entrada por llamada (60 % desde caché; el resultado de `mapear_campos` es grande) y ~800 de salida por llamada.

| Modelo | $/MTok entrada · salida | Por caso | 200 casos/mes |
|---|---|---|---|
| Claude Opus 5.5 (actual) | 4 · 20 | ≈ $0,14 | ≈ $28 |
| Claude Sonnet 5.5 | 2 · 10 | ≈ $0,07 | ≈ $14 |
| Claude Haiku 5.5 | 0,10 · 0,50 | ≈ $0,004 | ≈ $0,8 |
| Gemini 4 Hydrogen (tier pago) | 1,50 · 7,50 | ≈ $0,05 | ≈ $10,5 |
| Gemini 3.5 Flash-Lite (tier pago) | 0,30 · 2,50 | ≈ $0,014 | ≈ $2,8 |
| Gemini (tier gratuito de AI Studio, el configurado) | 0 · 0 | $0 (con límites de tasa) | $0 |

**Proveedor alternativo: Gemini.** El agente funciona igual con Google Gemini (`LLM_PROVIDER=gemini`), que se elige por conversación en el selector del chat. La capa `src/core/llm.ts` abstrae el proveedor: las herramientas, la confirmación humana y el frontend no cambian. Con el tier gratuito de AI Studio el costo es $0 (precios de referencia en tier pago, según aistudio.google.com/docs/pricing a noviembre de 2026: `gemini-4-hydrogen` $1,50 · $7,50; `gemini-3.8-flash` $0,75 · $3,75 hasta el 31-dic-2026; `gemini-3.5-flash-lite` $0,30 · $2,50; los Gemini 4 más caros, Carbon/Argon $2 · $10, que suben a $4 · $20 desde el 1-dic-2026, y Neon $3 · $15, no están en el tier gratuito y no se usan), a cambio de límites de solicitudes por minuto y por día (por eso las keys rotan ante un 429) y de que Google puede usar los datos del tier gratuito para mejorar sus productos. En producción con datos reales de clientes, conviene un tier pago o Vertex AI, o Claude con un acuerdo empresarial.

- Frente a horas de trabajo manual por formulario, el costo del modelo es marginal. La mayor parte del ahorro viene de la lógica determinista (que no consume tokens).
- Optimización: respuestas de herramientas compactas, caché del prompt, y Sonnet o Haiku si la evaluación con los 4 casos mantiene la calidad.

## 9. Consideraciones de producción

- **Protección del despliegue público:** las keys solo viven en variables del servidor (nunca llegan al navegador ni al repositorio). Para que un tercero no agote la cuota usando el chat: límite de mensajes por IP y global por hora (`RATE_LIMIT_PER_HOUR`, `RATE_LIMIT_GLOBAL_PER_HOUR`), límite de sesiones nuevas, mensajes de máximo 4.000 caracteres y código de acceso opcional (`ACCESS_CODE`) que entrega una cookie HttpOnly firmada con HMAC y también protege los archivos de `/out`. Implementado en `src/core/guard.ts`.
- **Repositorio vivo:** datos maestros en una base (o lista SharePoint) con responsable por campo (Jurídica, Tesorería, Contabilidad) y alertas automáticas de soportes por vencer (por ejemplo, renovar la Cámara de Comercio cada 30 días).
- **Firma electrónica:** integrar DocuSign o Adobe Sign para el representante legal; el estado del paquete pasa a FIRMADO con trazabilidad.
- **Formularios reales:** soportar PDF escaneados sin AcroForm (posicionar texto por coordenadas o usar visión) y Excel con validaciones o listas desplegables (respetar los valores permitidos).
- **Seguridad:** la certificación bancaria y los datos financieros son sensibles. Cifrado, acceso por rol y enlaces de descarga temporales.
- **Glosario que aprende:** cada mapeo APROXIMADO o MANUAL confirmado se propone como nuevo sinónimo (con aprobación humana).
- **Persistencia** de sesiones (Redis o Postgres), SSO y `demo.ts` como pruebas de regresión en CI.

## 10. Cómo ejecutar

```bash
npm install
cp .env.example .env     # ANTHROPIC_API_KEY
npm run demo             # determinista, sin LLM
npm run dev              # http://localhost:3000
```

Despliegue en Render: Build `npm ci` · Start `npx tsx src/server.ts` · variables `ANTHROPIC_API_KEY` y `FECHA_REFERENCIA`.
