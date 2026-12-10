import {
  createParamDecorator,
  type ExecutionContext,
  Injectable,
  type PipeTransform,
} from '@nestjs/common';
import { CurrentUserProvider } from './current-user.provider.js';
import type { User } from './user.entity.js';

/** Resuelve el usuario actual con `CurrentUserProvider`. */
@Injectable()
export class CurrentUserPipe implements PipeTransform<unknown, Promise<User>> {
  constructor(private readonly currentUser: CurrentUserProvider) {}

  transform(): Promise<User> {
    return this.currentUser.getCurrentUser();
  }
}

const RequestParam = createParamDecorator(
  (_data: unknown, context: ExecutionContext): unknown =>
    context.switchToHttp().getRequest(),
);

/**
 * Inyecta el usuario actual en un parámetro del controlador:
 * `handler(@CurrentUser() user: User)`. El módulo del controlador debe
 * importar `UsersModule`.
 */
export const CurrentUser = (): ParameterDecorator =>
  RequestParam(undefined, CurrentUserPipe);
