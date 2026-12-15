import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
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
import { ErrorResponseDto } from '../common/errors/error-response.dto.js';
import { gameConfig } from '../common/game.config.js';
import { CurrentUser } from '../users/current-user.decorator.js';
import type { User } from '../users/user.entity.js';
import {
  CreatePronunciationAttemptDto,
  PronunciationItemParamsDto,
  PronunciationSessionIdParamsDto,
} from './dto/pronunciation-requests.dto.js';
import {
  PronunciationAttemptResultDto,
  PronunciationCompleteResultDto,
  PronunciationItemDto,
  PronunciationSessionDto,
} from './dto/pronunciation.dto.js';
import { PronunciationService } from './pronunciation.service.js';

const {
  words,
  phrases,
  phraseMinWords,
  phraseMaxWords,
  maxAttempts,
  pointsExcellent,
  pointsGood,
  dailyPointsCap,
} = gameConfig.pronunciation;

const SESSION_NOT_FOUND = {
  type: ErrorResponseDto,
  description:
    'PRONUNCIATION_SESSION_NOT_FOUND: la sesión no existe o no es del usuario.',
};
const SESSION_FINISHED =
  'PRONUNCIATION_SESSION_FINISHED: la sesión ya terminó (completada o abandonada).';
const INVALID_ID = {
  type: ErrorResponseDto,
  description: 'VALIDATION_ERROR: id inválido.',
};
const INVALID_ITEM = {
  type: ErrorResponseDto,
  description:
    'VALIDATION_ERROR: ids inválidos o un `itemId` que no es un ítem de la sesión.',
};

@ApiTags('pronunciation')
@Controller('pronunciation/sessions')
export class PronunciationController {
  constructor(private readonly pronunciation: PronunciationService) {}

  @Post()
  @ApiOperation({
    summary: 'Empieza una sesión de Pronunciar',
    description: `${words} palabras y luego ${phrases} frases de ${phraseMinWords} a ${phraseMaxWords} palabras, del nivel del usuario (términos y ejemplos del vocabulario del seed, y líneas \`best\` de los diálogos); si falta contenido, se completa con el nivel inferior. La sesión activa anterior queda abandonada, sin puntos.`,
  })
  @ApiCreatedResponse({ type: PronunciationSessionDto })
  @ApiConflictResponse({
    type: ErrorResponseDto,
    description:
      'PRONUNCIATION_NO_CONTENT: no hay contenido para armar la sesión.',
  })
  create(@CurrentUser() user: User): Promise<PronunciationSessionDto> {
    return this.pronunciation.create(user);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Una sesión de Pronunciar, para retomarla' })
  @ApiOkResponse({ type: PronunciationSessionDto })
  @ApiBadRequestResponse(INVALID_ID)
  @ApiNotFoundResponse(SESSION_NOT_FOUND)
  get(
    @CurrentUser() user: User,
    @Param() { id }: PronunciationSessionIdParamsDto,
  ): Promise<PronunciationSessionDto> {
    return this.pronunciation.get(user, id);
  }

  @Post(':id/attempts')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Puntúa un intento de un ítem',
    description: `El back normaliza el objetivo y cada alternativa, las alinea por LCS y se queda con la de mayor puntaje (en empate, la primera). Hasta ${maxAttempts} intentos por ítem; cuenta el mejor. Acredita al instante lo que gana el ítem (la primera vez que se puntúa, o la diferencia si sube su mejor calidad), con el tope diario; todo intento cuenta como actividad del día.`,
  })
  @ApiOkResponse({ type: PronunciationAttemptResultDto })
  @ApiBadRequestResponse({
    type: ErrorResponseDto,
    description:
      'VALIDATION_ERROR: `alternatives` vacías o inválidas (0 o más de 5, cadenas vacías o de más de 200 caracteres), o un `itemId` que no es de la sesión.',
  })
  @ApiNotFoundResponse(SESSION_NOT_FOUND)
  @ApiConflictResponse({
    type: ErrorResponseDto,
    description: `${SESSION_FINISHED} PRONUNCIATION_NO_ATTEMPTS_LEFT: el ítem ya usó sus ${maxAttempts} intentos o se saltó.`,
  })
  attempt(
    @CurrentUser() user: User,
    @Param() { id }: PronunciationSessionIdParamsDto,
    @Body() body: CreatePronunciationAttemptDto,
  ): Promise<PronunciationAttemptResultDto> {
    return this.pronunciation.attempt(user, id, body);
  }

  @Post(':id/items/:itemId/skip')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: '"No puedo hablar ahora": salta un ítem',
    description:
      'El ítem queda terminado y conserva su mejor intento, si lo hubo; después no admite intentos. Saltar dos veces no cambia nada.',
  })
  @ApiOkResponse({ type: PronunciationItemDto })
  @ApiBadRequestResponse(INVALID_ITEM)
  @ApiNotFoundResponse(SESSION_NOT_FOUND)
  @ApiConflictResponse({
    type: ErrorResponseDto,
    description: SESSION_FINISHED,
  })
  skip(
    @CurrentUser() user: User,
    @Param() { id, itemId }: PronunciationItemParamsDto,
  ): Promise<PronunciationItemDto> {
    return this.pronunciation.skip(user, id, itemId);
  }

  @Post(':id/complete')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Completa la sesión y suma los puntos',
    description: `Se puede en cualquier momento; los ítems sin intentos dan 0. Los puntos (${pointsExcellent} por \`excellent\` y ${pointsGood} por \`good\`, con tope de ${dailyPointsCap} por día local del usuario) ya se acreditaron en cada intento y no hay bono: completar cierra la sesión y evalúa los logros.`,
  })
  @ApiOkResponse({ type: PronunciationCompleteResultDto })
  @ApiBadRequestResponse(INVALID_ID)
  @ApiNotFoundResponse(SESSION_NOT_FOUND)
  @ApiConflictResponse({
    type: ErrorResponseDto,
    description: SESSION_FINISHED,
  })
  complete(
    @CurrentUser() user: User,
    @Param() { id }: PronunciationSessionIdParamsDto,
  ): Promise<PronunciationCompleteResultDto> {
    return this.pronunciation.complete(user, id);
  }
}
