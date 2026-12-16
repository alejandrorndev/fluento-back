/**
 * Constantes de cuentas y sesiones (fase 5). Igual que `gameConfig`, no
 * dependen del entorno; los límites de intentos se inyectan con
 * `AUTH_RATE_LIMITS` para que las pruebas e2e puedan desactivarlos.
 */
export const authConfig = {
  /** Duración deslizante de la sesión, en días, según el tipo de usuario. */
  sessionDays: { guest: 365, registered: 30 },
  /** La sesión (y la cookie) se renuevan como mucho una vez por este lapso. */
  renewEveryMs: 24 * 60 * 60 * 1000,
  /** Largo del nombre del invitado, ya recortado. */
  guestName: { min: 2, max: 30 },
  /** Intentos para generar un código de recuperación que no exista ya. */
  recoveryCodeAttempts: 5,
  /**
   * Vida máxima de la sesión de un registrado desde que se creó, aunque se
   * siga usando. El invitado no tiene tope: 365 días deslizantes.
   */
  registeredMaxDays: 180,
  /** Vida del enlace para restablecer la contraseña (fase 6), en minutos. */
  passwordResetTokenMinutes: 30,
  /**
   * Límites de intentos, en memoria. Las reglas por IP agrupan IPv6 por su
   * prefijo /64; las de `by: 'user'` cuentan por usuario de la sesión.
   */
  rateLimits: {
    /** `POST /auth/guest`, por IP. */
    guest: { max: 10, windowMs: 60 * 60 * 1000 },
    /** `POST /auth/recover`, por IP. */
    recover: { max: 5, windowMs: 15 * 60 * 1000 },
    /** `POST /auth/login`, por IP. */
    login: { max: 5, windowMs: 15 * 60 * 1000 },
    /** `POST /auth/default-user/claim`, por IP. */
    defaultUserClaim: { max: 10, windowMs: 60 * 60 * 1000 },
    /** Endpoints que verifican la contraseña actual (corte 15), por usuario. */
    passwordCheck: { max: 5, windowMs: 15 * 60 * 1000 },
    /** `POST /auth/register` (corte 15), por usuario. */
    register: { max: 5, windowMs: 60 * 60 * 1000 },
    /**
     * Tope GLOBAL (todas las IP juntas) de códigos de recuperación fallidos:
     * frena una búsqueda distribuida del espacio de códigos.
     */
    recoverFailuresGlobal: { max: 300, windowMs: 60 * 60 * 1000 },
    /** `POST /auth/password-reset/request` (fase 6), por IP. */
    passwordResetRequest: { max: 5, windowMs: 15 * 60 * 1000 },
    /**
     * `POST /auth/password-reset/request`, por correo normalizado (exista o
     * no la cuenta): frena el envío repetido de correos a una misma persona.
     */
    passwordResetEmail: { max: 3, windowMs: 60 * 60 * 1000 },
    /**
     * `POST /auth/password-reset/confirm` y `/verify` (fase 6), por IP, en
     * una sola cubeta compartida.
     */
    passwordResetConfirm: { max: 10, windowMs: 15 * 60 * 1000 },
  },
} as const;

export interface RateLimitRule {
  /** Intentos permitidos dentro de la ventana. */
  max: number;
  windowMs: number;
}

export type RateLimitName = keyof typeof authConfig.rateLimits;

/**
 * Reglas de los límites de intentos; una regla ausente no limita y `null` los
 * desactiva todos (pruebas e2e).
 */
export type RateLimitRules = Partial<
  Record<RateLimitName, RateLimitRule>
> | null;

/** Token de las reglas de los límites de intentos (`RateLimitRules`). */
export const AUTH_RATE_LIMITS = Symbol('AUTH_RATE_LIMITS');
