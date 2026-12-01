// Rutas de /api/contabilidad. Todas exigen sesión; las de cada cliente pasan
// además por cargarEmpresa, que decide quién puede entrar.
import express from "express";
import multer from "multer";
import { requireAuth } from "../auth.mjs";
import { cargarEmpresa, listarEmpresas } from "./acceso.mjs";
import { actualizarCuenta, actualizarTercero, crearCuenta, crearTercero, listarCuentas, listarTerceros } from "./catalogos.mjs";
import {
  accionComprobante,
  actualizarComprobante,
  contabilizarVarios,
  crearComprobante,
  descargarSoporteComprobante,
  listarComprobantes,
  subirSoporteComprobante,
  verComprobante,
} from "./comprobantes.mjs";
import { ErrorContable } from "./comun.mjs";
import { MAXIMO_DOCUMENTO } from "../documentos.mjs";
import { cargarReporte, causarDocumentos, documentosConocidos, listarDocumentos, omitirDocumento } from "./dian.mjs";
import { consultarFacturas, descargarFactura, escribirIva, guardarFactura, listarFacturas, verPdfFactura } from "./facturas.mjs";
import { deshacerImportacion, guardarPlantilla, importar, listarImportaciones, listarPlantillas } from "./importar.mjs";
import { balancePrueba, libroAuxiliar, libroDiario, movimientoPorComprobante } from "./libros.mjs";

/** Los archivos grandes solo se aceptan en la ruta de importación y con sesión. */
export const cuerpoImportacion = [requireAuth, express.json({ limit: "20mb" })];
export const RUTA_IMPORTAR = [
  "/contabilidad/empresas/:clienteId/importar",
  "/contabilidad/empresas/:clienteId/dian/cargar",
  "/contabilidad/empresas/:clienteId/facturas/consultar",
];

// Las facturas llegan hasta 15 MB; los soportes de comprobantes, lo mismo que el archivo de documentos.
const factura = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024 }, defParamCharset: "utf8" });
const soporte = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAXIMO_DOCUMENTO }, defParamCharset: "utf8" });

const empresa = express.Router({ mergeParams: true });
empresa.get("/cuentas", listarCuentas);
empresa.post("/cuentas", crearCuenta);
empresa.patch("/cuentas/:id", actualizarCuenta);
empresa.get("/terceros", listarTerceros);
empresa.post("/terceros", crearTercero);
empresa.patch("/terceros/:id", actualizarTercero);
empresa.get("/comprobantes", listarComprobantes);
empresa.post("/comprobantes", crearComprobante);
empresa.post("/comprobantes/contabilizar", contabilizarVarios);
empresa.get("/dian", listarDocumentos);
empresa.get("/dian/conocidos", documentosConocidos);
empresa.post("/dian/cargar", cargarReporte);
empresa.get("/facturas", listarFacturas);
empresa.post("/facturas", factura.fields([{ name: "xml", maxCount: 1 }, { name: "pdf", maxCount: 1 }]), guardarFactura);
empresa.post("/facturas/consultar", consultarFacturas);
empresa.post("/facturas/iva", escribirIva);
empresa.get("/facturas/ver", verPdfFactura);
empresa.get("/facturas/:id/descargar", descargarFactura);
empresa.post("/dian/causar", causarDocumentos);
empresa.post("/dian/documentos/:id/omitir", omitirDocumento);
empresa.get("/libros/movimiento", movimientoPorComprobante);
empresa.get("/comprobantes/:id", verComprobante);
empresa.patch("/comprobantes/:id", actualizarComprobante);
empresa.post("/comprobantes/:id/accion", accionComprobante);
empresa.post("/comprobantes/:id/soporte", soporte.single("archivo"), subirSoporteComprobante);
empresa.get("/soportes/:id", descargarSoporteComprobante);
empresa.get("/libros/diario", libroDiario);
empresa.get("/libros/auxiliar", libroAuxiliar);
empresa.get("/libros/balance", balancePrueba);
empresa.post("/importar", importar);
empresa.get("/importaciones", listarImportaciones);
empresa.post("/importaciones/:id/deshacer", deshacerImportacion);

export const contabilidad = express.Router();
contabilidad.use(requireAuth);
contabilidad.get("/empresas", listarEmpresas);
contabilidad.get("/plantillas", listarPlantillas);
contabilidad.post("/plantillas", guardarPlantilla);
// El id se declara en la ruta para que cargarEmpresa lo reciba en req.params.
contabilidad.use("/empresas/:clienteId", cargarEmpresa, empresa);

export function errorContabilidad(err, _req, res, next) {
  if (res.headersSent) return next(err);
  if (err instanceof ErrorContable) {
    res.status(err.status).json({ error: err.message, detalle: err.detalle });
  } else if (err?.code === "23505") {
    res.status(409).json({ error: "Ese registro ya existe." });
  } else if (err?.type === "entity.too.large" || err?.code === "LIMIT_FILE_SIZE") {
    res.status(413).json({ error: "El archivo o los datos son demasiado grandes. Divídelos." });
  } else if (err?.status >= 400 && err?.status < 500) {
    // Peticiones mal formadas (JSON dañado, por ejemplo) conservan su código.
    res.status(err.status).json({ error: "La solicitud no es válida." });
  } else {
    console.error("[api]", err);
    res.status(500).json({ error: "No se pudo completar la operación. Intenta de nuevo." });
  }
}
