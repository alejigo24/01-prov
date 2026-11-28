import type { AnyTool } from "../core/tool.js";
import { proveedorTools } from "./proveedor.js";

export const tools = proveedorTools as unknown as AnyTool[];

export const APP = {
  title: "Agente de Registro de Proveedor",
  subtitle: "Reto 1 · Periferia IT Group — llenado de formularios de clientes y paquete para firma del representante legal",
  suggestions: [
    "¿Qué solicitudes de clientes tenemos?",
    "Prepara el registro para co-industrias-delta",
    "¿Qué soportes están vencidos?",
    "Arma el paquete de ec-corpandina",
    "Resume el estado de todos los casos",
  ],
};
