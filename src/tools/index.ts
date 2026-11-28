import { registrar } from "../core/tool.js";
import * as proveedor from "./proveedor.js";

/** Cada export de src/tools/proveedor.ts queda registrado como proveedor_<export>. */
export const tools = registrar("proveedor", proveedor);

export const APP = {
  title: process.env.APP_TITLE ?? "Agente de Registro como Proveedor",
  subtitle: process.env.APP_SUBTITLE ?? "Solicitud del cliente → mapeo al maestro → formulario (xlsx/pdf) → paquete para firma",
  suggestions: [
    "¿Qué casos hay?",
    "Procesa el caso co-industrias-delta y arma el paquete",
    "Procesa ec-corp-andina: ¿qué campos y soportes faltan?",
    "Procesa hn-agroexport-sula con fecha 2026-09-01",
    "Procesa pa-logistica-istmo",
  ],
};
