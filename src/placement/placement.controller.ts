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
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { ErrorResponseDto } from '../common/errors/error-response.dto.js';
import { CurrentUser } from '../users/current-user.decorator.js';
import { MeDto } from '../users/dto/me.dto.js';
import type { User } from '../users/user.entity.js';
import {
  PlacementAnswerResultDto,
  PlacementAttemptDto,
  PlacementResultDto,
  PlacementStatusDto,
} from './dto/placement.dto.js';
import {
  ApplyPlacementDto,
  PlacementAnswerDto,
  PlacementAttemptIdParamsDto,
  StartPlacementAttemptDto,
} from './dto/placement-requests.dto.js';
import { placementConfig } from './placement.config.js';
import { PlacementService } from './placement.service.js';

const { cooldownDays, attemptExpiryHours } = placementConfig;

const INVALID_ID = {
  type: ErrorResponseDto,
  description: 'VALIDATION_ERROR: `id` no es un uuid.',
};
const BANK_UNAVAILABLE = {
  type: ErrorResponseDto,
  description:
    'PLACEMENT_UNAVAILABLE: al banco activo le falta una pregunta o un sustituto para armar la etapa. No se guarda nada; se puede reintentar más tarde.',
};
const ATTEMPT_NOT_FOUND = {
  type: ErrorResponseDto,
  description:
    'PLACEMENT_ATTEMPT_NOT_FOUND: el intento no existe o es de otro usuario.',
};
/**
 * `answers` y `finish` responden lo mismo a un intento que ya no está
 * abierto: 404 con el mensaje "ya no está abierto".
 */
const ATTEMPT_NOT_OPEN = {
  type: ErrorResponseDto,
  description: `PLACEMENT_ATTEMPT_NOT_FOUND: el intento no existe, es de otro usuario o ya no está abierto: abandonado (también si vence ahora, tras más de ${attemptExpiryHours} horas abierto) o, al responder, terminado. Para ese caso el mensaje dice "ya no está abierto".`,
};

@ApiTags('placement')
@Controller('placement')
export class PlacementController {
  constructor(private readonly placement: PlacementService) {}

  @Get('status')
  @ApiOperation({
    summary: 'Estado del examen de nivel del usuario',
    description: `Intento abierto (para "Continuar el examen"), último resultado y \`canStartAt\`: null si puede empezar ya; si no, ${cooldownDays} días después del último intento terminado. Un intento abierto más de ${attemptExpiryHours} horas se marca abandonado al consultarlo.`,
  })
  @ApiOkResponse({ type: PlacementStatusDto })
  status(@CurrentUser() user: User): Promise<PlacementStatusDto> {
    return this.placement.status(user);
  }

  @Post('attempts')
  @ApiOperation({
    summary: 'Empieza un examen de nivel, o devuelve el abierto',
    description: `Si hay un intento abierto lo devuelve (200) para retomarlo. Si no, crea uno (201) con la forma contraria a la del último iniciado y devuelve las preguntas de la etapa 1, de la más fácil a la más difícil, sin respuestas y con las opciones barajadas. Sin puntos ni logros.`,
  })
  @ApiCreatedResponse({
    type: PlacementAttemptDto,
    description: 'Intento nuevo.',
  })
  @ApiOkResponse({
    type: PlacementAttemptDto,
    description: 'Ya había un intento abierto; se devuelve ese.',
  })
  @ApiBadRequestResponse({
    type: ErrorResponseDto,
    description: 'VALIDATION_ERROR: cuerpo inválido.',
  })
  @ApiConflictResponse({
    type: ErrorResponseDto,
    description: `PLACEMENT_COOLDOWN: terminó un examen hace menos de ${cooldownDays} días; \`details.canStartAt\` (ISO 8601) dice desde cuándo puede repetirlo.`,
  })
  @ApiServiceUnavailableResponse(BANK_UNAVAILABLE)
  async start(
    @CurrentUser() user: User,
    @Body() body: StartPlacementAttemptDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<PlacementAttemptDto> {
    const { attempt, created } = await this.placement.start(user, body);
    response.status(created ? HttpStatus.CREATED : HttpStatus.OK);
    return attempt;
  }

  @Get('attempts/:id')
  @ApiOperation({
    summary: 'Un intento, para retomarlo',
    description: `Etapa en curso, sus preguntas (sin respuestas) y cuáles ya se respondieron, sin decir si se acertó. Un intento terminado trae \`result\`. Uno abierto más de ${attemptExpiryHours} horas pasa a \`abandoned\`.`,
  })
  @ApiOkResponse({ type: PlacementAttemptDto })
  @ApiBadRequestResponse(INVALID_ID)
  @ApiNotFoundResponse(ATTEMPT_NOT_FOUND)
  getAttempt(
    @CurrentUser() user: User,
    @Param() { id }: PlacementAttemptIdParamsDto,
  ): Promise<PlacementAttemptDto> {
    return this.placement.getAttempt(user, id);
  }

  @Post('attempts/:id/answers')
  @ApiOperation({
    summary: 'Responde una pregunta de la etapa en curso',
    description:
      'Guarda la respuesta sin decir si se acertó. `optionId: null` es "No lo sé" (cuenta como fallo). El tiempo de respuesta lo mide el servidor. Responde 204 sin cuerpo, salvo al responder la última pregunta de la etapa 1: el servidor calcula la ruta y responde 200 con `stage: 2` y las preguntas de la etapa 2 en `items`. Tras la última de la etapa 2 (204) falta llamar a `finish`.',
  })
  @ApiOkResponse({
    type: PlacementAnswerResultDto,
    description: 'Se cerró la etapa 1: preguntas de la etapa 2.',
  })
  @ApiNoContentResponse({ description: 'Respuesta guardada.' })
  @ApiServiceUnavailableResponse(BANK_UNAVAILABLE)
  @ApiBadRequestResponse({
    type: ErrorResponseDto,
    description:
      'VALIDATION_ERROR: `id` no es un uuid, cuerpo inválido o `optionId` que no es opción de la pregunta. PLACEMENT_ITEM_NOT_IN_STAGE: la pregunta no es de la etapa en curso.',
  })
  @ApiNotFoundResponse(ATTEMPT_NOT_OPEN)
  @ApiConflictResponse({
    type: ErrorResponseDto,
    description:
      'PLACEMENT_ALREADY_ANSWERED: la pregunta ya se respondió (no se puede cambiar).',
  })
  async answer(
    @CurrentUser() user: User,
    @Param() { id }: PlacementAttemptIdParamsDto,
    @Body() body: PlacementAnswerDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<PlacementAnswerResultDto | undefined> {
    const result = await this.placement.answer(user, id, body);
    if (result.items === null) {
      response.status(HttpStatus.NO_CONTENT);
      return undefined;
    }
    response.status(HttpStatus.OK);
    return result;
  }

  @Post('attempts/:id/finish')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Termina el examen y calcula el nivel estimado',
    description:
      'Exige todas las respuestas. Devuelve el nivel estimado, el desglose por nivel y por habilidad y la sugerencia respecto al nivel actual. Sobre un intento ya terminado devuelve el mismo resultado; sobre uno abandonado, el mismo 404 que `answers`.',
  })
  @ApiOkResponse({ type: PlacementResultDto })
  @ApiBadRequestResponse(INVALID_ID)
  @ApiNotFoundResponse(ATTEMPT_NOT_OPEN)
  @ApiConflictResponse({
    type: ErrorResponseDto,
    description:
      'PLACEMENT_INCOMPLETE: faltan respuestas (`details.answered` y `details.total`).',
  })
  finish(
    @CurrentUser() user: User,
    @Param() { id }: PlacementAttemptIdParamsDto,
  ): Promise<PlacementResultDto> {
    return this.placement.finish(user, id);
  }

  @Post('attempts/:id/apply')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Acepta o rechaza el resultado',
    description:
      'Con `accept: true` el nivel del usuario pasa a ser el del resultado, con `levelSource: placement` y como elegido, también si es igual al actual. Al bajar, las palabras de niveles superiores quedan en pausa (el front pide confirmarlo antes). Con `false` conserva su nivel. Una sola vez por intento.',
  })
  @ApiOkResponse({
    type: MeDto,
    description: 'El perfil del usuario después de decidir (con su nivel).',
  })
  @ApiBadRequestResponse({
    type: ErrorResponseDto,
    description: 'VALIDATION_ERROR: `id` no es un uuid o cuerpo inválido.',
  })
  @ApiNotFoundResponse(ATTEMPT_NOT_FOUND)
  @ApiConflictResponse({
    type: ErrorResponseDto,
    description:
      'PLACEMENT_INCOMPLETE: el intento no está terminado. PLACEMENT_ALREADY_APPLIED: ya se aceptó o rechazó.',
  })
  apply(
    @CurrentUser() user: User,
    @Param() { id }: PlacementAttemptIdParamsDto,
    @Body() { accept }: ApplyPlacementDto,
  ): Promise<MeDto> {
    return this.placement.apply(user, id, accept);
  }
}
