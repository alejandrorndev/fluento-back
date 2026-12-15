import {
  createParamDecorator,
  type ExecutionContext,
  Injectable,
  type PipeTransform,
} from '@nestjs/common';
import type { AuthenticatedRequest } from './authenticated-request.js';
import { CurrentUserProvider } from './current-user.provider.js';
import type { User } from './user.entity.js';

/** Resuelve el usuario actual del request con `CurrentUserProvider`. */
@Injectable()
export class CurrentUserPipe implements PipeTransform<
  AuthenticatedRequest,
  Promise<User>
> {
  constructor(private readonly currentUser: CurrentUserProvider) {}

  transform(request: AuthenticatedRequest): Promise<User> {
    return this.currentUser.getCurrentUser(request);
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
