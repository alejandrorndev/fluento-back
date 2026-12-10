import { Body, Controller, Patch } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiInternalServerErrorResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ErrorResponseDto } from '../common/errors/error-response.dto.js';
import { CurrentUser } from './current-user.decorator.js';
import { MeDto, UpdateMeDto } from './dto/me.dto.js';
import type { User } from './user.entity.js';
import { UsersService } from './users.service.js';

@ApiTags('me')
@Controller('me')
export class MeController {
  constructor(private readonly users: UsersService) {}

  @Patch()
  @ApiOperation({
    summary: 'Cambia el nivel de inglés del usuario actual',
    description:
      'Guarda el nivel y lo marca como elegido. Una sesión abierta no cambia; el nivel aplica desde la siguiente.',
  })
  @ApiOkResponse({ type: MeDto })
  @ApiBadRequestResponse({
    type: ErrorResponseDto,
    description:
      'VALIDATION_ERROR: `cefrLevel` falta o no es A1, A2, B1 ni B2, o hay propiedades no admitidas.',
  })
  @ApiInternalServerErrorResponse({
    type: ErrorResponseDto,
    description:
      'INTERNAL_ERROR: falta el usuario predeterminado (ejecuta `pnpm seed`).',
  })
  update(@CurrentUser() user: User, @Body() body: UpdateMeDto): Promise<MeDto> {
    return this.users.chooseLevel(user, body.cefrLevel);
  }
}
