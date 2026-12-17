import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiInternalServerErrorResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { ErrorResponseDto } from '../common/errors/error-response.dto.js';
import { CurrentUser } from './current-user.decorator.js';
import { MeDto, toMeDto, UpdateMeDto } from './dto/me.dto.js';
import type { User } from './user.entity.js';
import { UsersService } from './users.service.js';

@ApiTags('me')
@Controller('me')
export class MeController {
  constructor(private readonly users: UsersService) {}

  @Get()
  @ApiOperation({
    summary: 'El usuario de la sesión actual',
    description:
      'Perfil con el tipo de cuenta (`kind`), el correo y si el invitado tiene código de recuperación.',
  })
  @ApiOkResponse({ type: MeDto })
  @ApiUnauthorizedResponse({
    type: ErrorResponseDto,
    description: 'UNAUTHENTICATED: no hay una sesión vigente.',
  })
  me(@CurrentUser() user: User): MeDto {
    return toMeDto(user);
  }

  @Patch()
  @ApiOperation({
    summary: 'Cambia el nombre o el nivel de inglés del usuario actual',
    description:
      'Guarda el nombre y/o el nivel; el nivel queda marcado como elegido (`levelSource: manual`). Al subir, las palabras que vuelven de la pausa y ya vencieron se reparten en varios días (como mucho 10 por día) y bajan una caja si llevan mucho retraso; al bajar, las de niveles superiores quedan en pausa. Una sesión abierta no cambia; el nivel aplica desde la siguiente.',
  })
  @ApiOkResponse({ type: MeDto })
  @ApiBadRequestResponse({
    type: ErrorResponseDto,
    description:
      'VALIDATION_ERROR: no se envía ni `name` ni `cefrLevel`, `cefrLevel` no es A1, A2, B1 ni B2, `name` no tiene de 2 a 30 caracteres, o hay propiedades no admitidas.',
  })
  @ApiInternalServerErrorResponse({
    type: ErrorResponseDto,
    description:
      'INTERNAL_ERROR: falta el usuario predeterminado (ejecuta `pnpm seed`).',
  })
  update(@CurrentUser() user: User, @Body() body: UpdateMeDto): Promise<MeDto> {
    return this.users.updateProfile(user, body);
  }

  @Post('level-up/dismiss')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: '"Ahora no" a la sugerencia de subir de nivel',
    description:
      'Guarda cuándo el usuario descartó la sugerencia de subir de nivel de inglés; el panel no la vuelve a mostrar durante unos días. No cambia el nivel.',
  })
  @ApiNoContentResponse({ description: 'Sugerencia descartada.' })
  @ApiUnauthorizedResponse({
    type: ErrorResponseDto,
    description: 'UNAUTHENTICATED: no hay una sesión vigente.',
  })
  dismissLevelUp(@CurrentUser() user: User): Promise<void> {
    return this.users.dismissLevelUp(user);
  }
}
