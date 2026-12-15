import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'fluento:isPublic';

/** Marca una ruta (o un controlador) que no exige sesión. */
export const Public = (): MethodDecorator & ClassDecorator =>
  SetMetadata(IS_PUBLIC_KEY, true);
