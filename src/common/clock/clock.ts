/** Fuente de la hora actual. Ningún servicio llama a `new Date()` directamente. */
export interface Clock {
  now(): Date;
}

/** Token de inyección del reloj: `@Inject(CLOCK) private readonly clock: Clock`. */
export const CLOCK = Symbol('CLOCK');
