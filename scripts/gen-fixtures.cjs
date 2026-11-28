// Genera fixtures SIMULADOS del reto 1 (solo preparación; se reemplazan por los oficiales).
const fs = require("fs");
const ExcelJS = require("exceljs");
const { PDFDocument, StandardFonts } = require("pdf-lib");
const R = "fixtures/reto-01";
const mk = (p) => fs.mkdirSync(p, { recursive: true });
const j = (p, d) => fs.writeFileSync(p, JSON.stringify(d, null, 2));

async function pdfSimple(path, titulo, lineas) {
  const doc = await PDFDocument.create(); const page = doc.addPage([595, 842]); const f = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText(titulo, { x: 50, y: 780, size: 16, font: f });
  lineas.forEach((l, i) => page.drawText(l, { x: 50, y: 740 - i * 18, size: 11, font: f }));
  fs.writeFileSync(path, await doc.save());
}

(async () => {
  mk(`${R}/repositorio/soportes`); mk(`${R}/casos`);

  // ───── Repositorio maestro de Periferia
  j(`${R}/repositorio/datos-periferia.json`, {
    razon_social: "PERIFERIA IT GROUP S.A.S.",
    nombre_comercial: "Periferia IT Group",
    nit: "900111222", dv: "1",
    tipo_persona: "Jurídica",
    pais: "Colombia", departamento: "Antioquia", ciudad: "Medellín",
    direccion: "Carrera 43A # 1-50, Torre 2, Oficina 901",
    codigo_postal: "050021",
    telefono: "+57 604 444 1234",
    sitio_web: "www.periferiaitgroup.com",
    email_facturacion: "facturacion@periferiaitgroup.com",
    email_notificaciones: "proveedores@periferiaitgroup.com",
    actividad_economica_ciiu: "6201 - Actividades de desarrollo de sistemas informáticos",
    regimen_tributario: "Responsable de IVA - Régimen común",
    gran_contribuyente: "No", autorretenedor: "No", responsable_ica: "Sí",
    tamano_empresa: "Mediana",
    fecha_constitucion: "2012-03-15",
    numero_empleados: 420,
    representante_legal: { nombre: "Andrés Felipe Restrepo Gómez", tipo_documento: "CC", documento: "71.234.567", cargo: "Gerente General", email: "gerencia@periferiaitgroup.com", telefono: "+57 300 123 4567" },
    contacto_comercial: { nombre: "Diana Castro", cargo: "Directora Comercial", email: "diana.castro@periferiaitgroup.com", telefono: "+57 310 555 0001" },
    contacto_tesoreria: { nombre: "Luis Ramírez", cargo: "Tesorero", email: "tesoreria@periferiaitgroup.com", telefono: "+57 604 444 1235" },
    cuenta_bancaria: { banco: "Bancolombia", tipo_cuenta: "Corriente", numero_cuenta: "123-456789-01", titular: "PERIFERIA IT GROUP S.A.S.", swift: "COLOCOBM", moneda: "COP" },
    ingresos_anuales_ultimo_ejercicio: 48500000000, activos_totales: 21300000000, patrimonio: 9800000000,
    certificaciones: ["ISO 9001:2015", "ISO 27001:2022"],
  });

  // ───── Soportes + índice de vigencias
  const sop = [
    { tipo: "camara_comercio", nombre: "Certificado de existencia y representación legal (Cámara de Comercio)", archivo: "camara-comercio.pdf", fecha_expedicion: "2026-04-10", vigencia_dias: 30 },
    { tipo: "rut", nombre: "Registro Único Tributario (RUT)", archivo: "rut.pdf", fecha_expedicion: "2026-01-20", vigencia_dias: 365 },
    { tipo: "certificacion_bancaria", nombre: "Certificación bancaria", archivo: "certificacion-bancaria.pdf", fecha_expedicion: "2026-05-15", vigencia_dias: 30 },
    { tipo: "estados_financieros", nombre: "Estados financieros 2025 (dictaminados)", archivo: "estados-financieros-2025.pdf", fecha_expedicion: "2026-03-20", vigencia_dias: 365, periodo: "2025" },
    { tipo: "parafiscales", nombre: "Certificación de pago de aportes parafiscales y seguridad social", archivo: "parafiscales.pdf", fecha_expedicion: "2026-05-05", vigencia_dias: 30 },
    { tipo: "cedula_representante", nombre: "Cédula del representante legal", archivo: "cedula-representante.pdf", fecha_expedicion: "2020-06-01", vigencia_dias: null },
  ];
  for (const s of sop) await pdfSimple(`${R}/repositorio/soportes/${s.archivo}`, s.nombre, [`PERIFERIA IT GROUP S.A.S. - NIT 900.111.222-1`, `Fecha de expedición: ${s.fecha_expedicion}`, "Documento simulado para pruebas."]);
  j(`${R}/repositorio/soportes/indice-vigencias.json`, sop);

  // ───── Glosario de sinónimos
  j(`${R}/glosario-campos.json`, {
    razon_social: ["Razón social", "Nombre o razón social", "Nombre de la empresa", "Company name", "Legal name", "Denominación social", "Nombre del proveedor"],
    nit: ["NIT", "Número de identificación tributaria", "RUC", "RTN", "Tax ID", "Identificación fiscal", "No. de identificación", "NIT sin DV"],
    dv: ["DV", "Dígito de verificación"],
    nit_completo: ["NIT con DV", "NIT completo", "Identificación tributaria (con DV)"],
    direccion: ["Dirección", "Dirección principal", "Domicilio", "Address", "Dirección fiscal"],
    ciudad: ["Ciudad", "City", "Municipio"],
    pais: ["País", "Country"],
    telefono: ["Teléfono", "Teléfono fijo", "Phone", "Teléfono de contacto"],
    email_facturacion: ["Correo de facturación", "Email facturación electrónica", "Correo para facturas", "Billing email"],
    email_notificaciones: ["Correo de notificaciones", "Email", "Correo electrónico", "E-mail de contacto"],
    actividad_economica_ciiu: ["Actividad económica", "Código CIIU", "CIIU", "Giro del negocio", "Business activity"],
    regimen_tributario: ["Régimen tributario", "Régimen", "Tipo de contribuyente"],
    gran_contribuyente: ["¿Es gran contribuyente?", "Gran contribuyente"],
    autorretenedor: ["¿Es autorretenedor?", "Autorretenedor"],
    representante_legal_nombre: ["Representante legal", "Nombre del representante legal", "Legal representative", "Apoderado"],
    representante_legal_documento: ["Documento del representante legal", "Cédula representante legal", "No. identificación representante", "ID representante"],
    representante_legal_cargo: ["Cargo del representante", "Cargo"],
    contacto_comercial_nombre: ["Contacto comercial", "Nombre contacto comercial", "Sales contact"],
    contacto_comercial_email: ["Correo contacto comercial", "Email contacto comercial"],
    contacto_comercial_telefono: ["Teléfono contacto comercial"],
    banco: ["Banco", "Entidad bancaria", "Bank"],
    tipo_cuenta: ["Tipo de cuenta", "Account type"],
    numero_cuenta: ["Número de cuenta", "No. cuenta", "Cuenta bancaria", "Account number"],
    titular_cuenta: ["Titular de la cuenta", "Beneficiario", "Account holder"],
    swift: ["SWIFT", "Código SWIFT", "BIC"],
    tamano_empresa: ["Tamaño de la empresa", "Tamaño empresa", "Clasificación empresarial"],
    fecha_constitucion: ["Fecha de constitución", "Fecha de creación", "Incorporation date"],
    numero_empleados: ["Número de empleados", "No. empleados", "Number of employees"],
    sitio_web: ["Sitio web", "Página web", "Website"],
  });

  // ───── Casos
  const casos = [
    { id: "co-industrias-delta", cliente: "Industrias Delta S.A.", pais: "CO", formato: "excel", fecha_solicitud: "2026-05-25", fecha_limite: "2026-06-05",
      campos: [["Nombre o razón social", "B4"], ["NIT sin DV", "B5"], ["DV", "D5"], ["Dirección principal", "B6"], ["Ciudad", "B7"], ["Teléfono", "D7"], ["Correo para facturas", "B8"], ["Código CIIU", "B9"], ["Régimen tributario", "B10"], ["¿Es gran contribuyente?", "B11"], ["¿Es autorretenedor?", "D11"], ["Nombre del representante legal", "B13"], ["Cédula representante legal", "B14"], ["Banco", "B16"], ["Tipo de cuenta", "D16"], ["No. cuenta", "B17"], ["Titular de la cuenta", "B18"]],
      soportes: [["camara_comercio", 30], ["rut", 365], ["certificacion_bancaria", 30], ["parafiscales", 30]] },
    { id: "ec-corpandina", cliente: "Corporación Andina del Ecuador S.A.", pais: "EC", formato: "pdf", fecha_solicitud: "2026-05-26", fecha_limite: "2026-06-10",
      campos: [["Denominación social", "denominacion"], ["RUC", "ruc"], ["Domicilio", "domicilio"], ["País", "pais"], ["E-mail de contacto", "email"], ["Giro del negocio", "giro"], ["Apoderado", "apoderado"], ["ID representante", "id_rep"], ["Entidad bancaria", "banco"], ["Account number", "cuenta"], ["Código SWIFT", "swift"], ["Fecha de constitución", "fecha_const"]],
      soportes: [["camara_comercio", 90], ["estados_financieros", 365], ["certificacion_bancaria", 60]] },
    { id: "hn-agroexport-sula", cliente: "Agroexportadora del Valle de Sula S. de R.L.", pais: "HN", formato: "excel", fecha_solicitud: "2026-05-27", fecha_limite: "2026-06-12",
      campos: [["Company name", "C3"], ["Tax ID", "C4"], ["Address", "C5"], ["City", "C6"], ["Country", "C7"], ["Legal representative", "C9"], ["Sales contact", "C10"], ["Email contacto comercial", "C11"], ["Bank", "C13"], ["Account number", "C14"], ["BIC", "C15"], ["Number of employees", "C17"], ["Licencia de operación municipal", "C18"], ["Póliza de responsabilidad civil", "C19"]],
      soportes: [["camara_comercio", 60], ["rut", 365], ["estados_financieros", 365], ["poliza_rc", 365]] },
    { id: "pa-logistica-istmo", cliente: "Logística Istmo Corp.", pais: "PA", formato: "pdf", fecha_solicitud: "2026-05-28", fecha_limite: "2026-06-15",
      campos: [["Legal name", "legal_name"], ["Identificación fiscal", "tax_id"], ["Dirección fiscal", "address"], ["Website", "website"], ["Business activity", "activity"], ["Incorporation date", "incorporation"], ["Legal representative", "legal_rep"], ["Cargo", "rep_title"], ["Bank", "bank"], ["Account type", "account_type"], ["Account number", "account_number"], ["Correo electrónico de facturación", "billing_email"], ["Tamaño de la empresa", "size"]],
      soportes: [["camara_comercio", 30], ["estados_financieros", 365], ["parafiscales", 30], ["cedula_representante", null]] },
  ];
  for (const c of casos) {
    const d = `${R}/casos/${c.id}`; mk(d);
    j(`${d}/solicitud.json`, { id: c.id, cliente: c.cliente, pais: c.pais, formato: c.formato, fecha_solicitud: c.fecha_solicitud, fecha_limite: c.fecha_limite, contacto_cliente: `compras@${c.id.split("-").slice(1).join("")}.com`, campos_solicitados: c.campos.map((x) => x[0]), soportes_requeridos: c.soportes.map(([tipo, max]) => ({ tipo, vigencia_maxima_dias: max })) });
    j(`${d}/plantilla-${c.formato === "excel" ? "celdas" : "campos"}.json`, c.campos.map(([etiqueta, ref]) => (c.formato === "excel" ? { etiqueta, hoja: "Registro", celda: ref } : { etiqueta, campo: ref })));
  }

  // Plantilla Excel real para Industrias Delta (etiquetas en A/C, valores en B/D)
  const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet("Registro");
  ws.getCell("A1").value = "FORMATO DE REGISTRO DE PROVEEDORES - INDUSTRIAS DELTA S.A."; ws.getCell("A1").font = { bold: true, size: 14 };
  for (const [et, cel] of casos[0].campos) { const col = cel[0] === "B" ? "A" : "C"; ws.getCell(col + cel.slice(1)).value = et; ws.getCell(col + cel.slice(1)).font = { bold: true }; }
  ws.getCell("A20").value = "Firma del representante legal:"; ws.getColumn(1).width = 34; ws.getColumn(2).width = 40; ws.getColumn(3).width = 26; ws.getColumn(4).width = 26;
  await wb.xlsx.writeFile(`${R}/casos/co-industrias-delta/plantilla.xlsx`);

  // Plantilla PDF con AcroForm para Corpandina
  const pdf = await PDFDocument.create(); const pg = pdf.addPage([595, 842]); const font = await pdf.embedFont(StandardFonts.Helvetica); const form = pdf.getForm();
  pg.drawText("FORMULARIO DE CALIFICACIÓN DE PROVEEDORES - CORPANDINA".normalize("NFD").replace(/[̀-ͯ]/g, ""), { x: 40, y: 800, size: 12, font });
  casos[1].campos.forEach(([et, campo], i) => { const y = 760 - i * 40; pg.drawText(et.normalize("NFD").replace(/[̀-ͯ]/g, ""), { x: 40, y: y + 4, size: 9, font }); const tf = form.createTextField(campo); tf.addToPage(pg, { x: 220, y, width: 330, height: 20 }); });
  fs.writeFileSync(`${R}/casos/ec-corpandina/plantilla.pdf`, await pdf.save());

  fs.writeFileSync(`${R}/ESPERADO.md`, `# Fixtures SIMULADOS (preparación)
- co-industrias-delta: Excel con plantilla .xlsx · Cámara de Comercio con 50 días (>30) → VENCIDO, renovar antes de firmar.
- ec-corpandina: PDF con AcroForm · todo disponible y vigente → LISTO_PARA_FIRMA.
- hn-agroexport-sula: Excel sin plantilla · cámara 50 días ≤60 ok · campos sin dato en el repositorio (licencia municipal, póliza RC) y soporte inexistente (poliza_rc).
- pa-logistica-istmo: PDF sin plantilla · cámara >30 días (VENCIDO) · parafiscales por vencer · etiqueta "Correo electrónico de facturación" mapeada por aproximación.
`);
  console.log("ok");
})();
