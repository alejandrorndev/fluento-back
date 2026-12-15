/** La sesión con la que llegó el request (sin el token ni su hash). */
export interface AuthSession {
  id: string;
  userId: string;
  expiresAt: Date;
}
