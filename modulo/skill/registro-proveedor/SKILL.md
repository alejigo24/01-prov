---
name: registro-proveedor
description: Conocimiento del proceso de registro de Periferia como proveedor (glosario, identificador tributario por país, soportes y vigencias, reglas RN1–RN5). Úsalo al llenar formularios de clientes.
---

# Registro como proveedor — conocimiento

## El proceso
Los clientes piden a Periferia registrarse como proveedor enviando un formulario propio (Excel, PDF o portal web) y una lista de soportes. Hoy se transcribe a mano desde el repositorio maestro; el agente llena el formulario desde `repositorio/maestro.json`, arma el paquete y lo deja listo para la firma del representante legal.

## Maestro y glosario
- `maestro.json`: datos de Periferia (razón social, NIT 900123456-7, dirección, representante legal Roberto Andrade Salazar, contactos, CIIU, banco…). Claves `snake_case`, rutas con punto (`representante_legal.nombre`).
- `glosario-campos.json`: etiqueta que usa el cliente → clave del maestro (p. ej. "Domicilio fiscal" → `direccion`). Sinónimo exacto → lleno; aproximado (similitud < 0.8) → requiere confirmación; sin equivalente → faltante.

## Reglas de negocio
| Regla | Qué dice |
|---|---|
| RN1 | Identificador tributario: CO → NIT, EC/PE/PA → RUC, HN → RTN. Para otros países se llena con el NIT y se marca "identificador extranjero" (requiere confirmación). |
| RN2 | Datos bancarios solo si la plantilla los pide; nunca en el borrador de correo. |
| RN3 | Soporte vencido (`vigencia_hasta` < fecha de ejecución) o exigido ausente → bloquea "listo para firma". Campo faltante no bloquea, pero va en el checklist. |
| RN4 | Ninguna acción externa sin confirmación explícita del usuario en el turno inmediatamente anterior. |
| RN5 | Toda ejecución deja `out/<caso>/log.jsonl`. |

## Soportes del repositorio
Cámara de comercio (vigencia 30 días), RUT, certificación bancaria, parafiscales, estados financieros 2025, ISO 9001. Cada uno con `vigencia_hasta`.

## Formatos
- xlsx → `out/<caso>/formulario.xlsx` en la hoja y celda exactas de `plantilla-celdas.json`.
- pdf → `out/<caso>/formulario.pdf` con etiqueta y valor en el orden de `plantilla-campos.json`.
- portal → formato no soportado; `out/<caso>/valores-portal.md` para copiar.

## Paquete para firma
`out/<caso>/paquete/`: formulario, copias de los soportes presentes, `checklist.md`, `borrador-correo.md`. El envío solo se simula (`ENVIO-SIMULADO.md`).
