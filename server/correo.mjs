// Envío de correos por la API (HTTPS) de un servicio de envío. Se usa HTTPS y
// no SMTP porque Railway bloquea el SMTP en sus planes básicos.
// Variables del servidor: CORREO_PROVEEDOR ("resend" o "brevo"),
// CORREO_API_KEY, CORREO_REMITENTE (correo verificado en ese servicio) y,
// opcional, CORREO_NOMBRE. Sin ellas no se envía nada: las alertas siguen
// funcionando dentro de la plataforma.

const PROVEEDORES = {
  resend: ({ clave, remitente, nombre, para, asunto, texto, html }) => ({
    url: "https://api.resend.com/emails",
    headers: { Authorization: `Bearer ${clave}` },
    cuerpo: { from: `${nombre} <${remitente}>`, to: [para], subject: asunto, text: texto, html },
  }),
  brevo: ({ clave, remitente, nombre, para, asunto, texto, html }) => ({
    url: "https://api.brevo.com/v3/smtp/email",
    headers: { "api-key": clave },
    cuerpo: { sender: { name: nombre, email: remitente }, to: [{ email: para }], subject: asunto, textContent: texto, htmlContent: html },
  }),
};

let enviador = null;

/** Para pruebas locales: sustituye el envío real. */
export function usarEnviador(fn) {
  enviador = fn;
}

const proveedor = () => (process.env.CORREO_PROVEEDOR || "resend").trim().toLowerCase();

export function correoConfigurado() {
  return Boolean(enviador || (process.env.CORREO_API_KEY && process.env.CORREO_REMITENTE && PROVEEDORES[proveedor()]));
}

/** Envía un correo a una persona. Lanza un error si el servicio lo rechaza. */
export async function enviarCorreo({ para, asunto, texto, html }) {
  if (enviador) return enviador({ para, asunto, texto, html });
  if (!correoConfigurado()) throw new Error("El correo no está configurado.");
  const pedido = PROVEEDORES[proveedor()]({
    clave: process.env.CORREO_API_KEY,
    remitente: process.env.CORREO_REMITENTE,
    nombre: process.env.CORREO_NOMBRE || "Alertas GCT",
    para,
    asunto,
    texto,
    html,
  });
  const res = await fetch(pedido.url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json", ...pedido.headers },
    body: JSON.stringify(pedido.cuerpo),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    const cuerpo = await res.text().catch(() => "");
    throw new Error(`El servicio de correo respondió ${res.status}: ${cuerpo.slice(0, 200)}`);
  }
}
