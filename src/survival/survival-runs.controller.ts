import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Res,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { ErrorResponseDto } from '../common/errors/error-response.dto.js';
import { gameConfig } from '../common/game.config.js';
import {
  SessionIdParamsDto,
  SubmitAnswerDto,
} from '../study/dto/study-requests.dto.js';
import { CurrentUser } from '../users/current-user.decorator.js';
import type { User } from '../users/user.entity.js';
import {
  SurvivalAbandonResultDto,
  SurvivalAnswerResultDto,
  SurvivalRunDto,
} from './dto/survival.dto.js';
import { SurvivalService } from './survival.service.js';

const RUN_NOT_FOUND = {
  type: ErrorResponseDto,
  description:
    'SURVIVAL_RUN_NOT_FOUND: la partida no existe o no es del usuario.',
};
const INVALID_INPUT = {
  type: ErrorResponseDto,
  description: 'VALIDATION_ERROR: datos inválidos.',
};
const RUN_FINISHED = 'SURVIVAL_RUN_FINISHED: la partida ya terminó.';

@ApiTags('survival')
@Controller('survival-runs')
export class SurvivalRunsController {
  constructor(private readonly survival: SurvivalService) {}

  @Post()
  @ApiOperation({
    summary: 'Empieza una partida de Supervivencia, o devuelve la abierta',
    description: `Una partida empieza con ${gameConfig.survival.lives} vidas. Los ejercicios salen, uno a la vez y sin repetir, de las palabras que el usuario ya empezó: \`choice\` en cajas 1–2 y \`write\` en cajas 3–5.`,
  })
  @ApiCreatedResponse({ type: SurvivalRunDto, description: 'Partida nueva.' })
  @ApiOkResponse({
    type: SurvivalRunDto,
    description: 'Ya había una partida abierta; se devuelve esa.',
  })
  @ApiConflictResponse({
    type: ErrorResponseDto,
    description: `SURVIVAL_LOCKED: el usuario aún no tiene ${gameConfig.survival.unlockStartedWords} palabras empezadas disponibles para su nivel (las pausadas, por encima de su nivel, no cuentan).`,
  })
  async start(
    @CurrentUser() user: User,
    @Res({ passthrough: true }) response: Response,
  ): Promise<SurvivalRunDto> {
    const { run, created } = await this.survival.start(user);
    response.status(created ? HttpStatus.CREATED : HttpStatus.OK);
    return run;
  }

  @Get(':id')
  @ApiOperation({ summary: 'Una partida de Supervivencia' })
  @ApiOkResponse({ type: SurvivalRunDto })
  @ApiBadRequestResponse(INVALID_INPUT)
  @ApiNotFoundResponse(RUN_NOT_FOUND)
  get(
    @CurrentUser() user: User,
    @Param() { id }: SessionIdParamsDto,
  ): Promise<SurvivalRunDto> {
    return this.survival.get(user, id);
  }

  @Post(':id/answers')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Responde el ejercicio vigente de la partida',
    description:
      'Mismo cuerpo que en la sesión de estudio: en `choice`, `answer` es el `id` de la opción; en `write`, el texto. Un fallo quita una vida; con 0 vidas la partida termina (`lost`), y si ya salieron todas las palabras empezadas disponibles para su nivel (las pausadas no salen) termina como `cleared`. Cada acierto acredita sus puntos al instante (`progress`) y toda respuesta cuenta como actividad del día (racha y bono diario); al terminar se actualiza el récord.',
  })
  @ApiOkResponse({ type: SurvivalAnswerResultDto })
  @ApiBadRequestResponse({
    type: ErrorResponseDto,
    description:
      'VALIDATION_ERROR: datos inválidos, respuesta vacía o, en `choice`, un id que no es una de las opciones.',
  })
  @ApiNotFoundResponse(RUN_NOT_FOUND)
  @ApiConflictResponse({
    type: ErrorResponseDto,
    description: `${RUN_FINISHED} EXERCISE_ALREADY_ANSWERED: \`exerciseId\` no es el ejercicio vigente (ya se respondió o no es de la partida).`,
  })
  answer(
    @CurrentUser() user: User,
    @Param() { id }: SessionIdParamsDto,
    @Body() body: SubmitAnswerDto,
  ): Promise<SurvivalAnswerResultDto> {
    return this.survival.answer(user, id, body);
  }

  @Post(':id/abandon')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Termina la partida (`abandoned`); los puntos de los aciertos ya están acreditados',
  })
  @ApiOkResponse({ type: SurvivalAbandonResultDto })
  @ApiBadRequestResponse(INVALID_INPUT)
  @ApiNotFoundResponse(RUN_NOT_FOUND)
  @ApiConflictResponse({ type: ErrorResponseDto, description: RUN_FINISHED })
  abandon(
    @CurrentUser() user: User,
    @Param() { id }: SessionIdParamsDto,
  ): Promise<SurvivalAbandonResultDto> {
    return this.survival.abandon(user, id);
  }
}
