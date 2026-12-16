/** Un correo listo para enviar: versión HTML y versión de texto. */
export interface MailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
}

/** Envía correos. Lanza si el proveedor no lo aceptó. */
export interface Mailer {
  send(message: MailMessage): Promise<void>;
}

/** Token de inyección del `Mailer` (`@Inject(MAILER) mailer: Mailer`). */
export const MAILER = Symbol('MAILER');
