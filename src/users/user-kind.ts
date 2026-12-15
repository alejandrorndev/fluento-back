/** Tipo de cuenta: invitado (sin credenciales) o registrado (correo y contraseña). */
export const USER_KINDS = ['guest', 'registered'] as const;

export type UserKind = (typeof USER_KINDS)[number];
