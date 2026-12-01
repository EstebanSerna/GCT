// Contacto por WhatsApp desde la página web.

/** WhatsApp de la firma, con indicativo de país y sin signos. */
export const WHATSAPP_GCT = "573103844542";
export const WHATSAPP_GCT_VISIBLE = "+57 310 384 4542";

export const SALUDO_WEB = "Hola, vengo de la página web de Gerencia Contable y Tributaria.";

/** Abre un chat con el mensaje ya escrito. Sin número, la persona escoge a quién enviarlo. */
export const enlaceWhatsApp = (mensaje: string, numero: string = WHATSAPP_GCT) =>
  `https://wa.me/${numero}?text=${encodeURIComponent(mensaje)}`;
