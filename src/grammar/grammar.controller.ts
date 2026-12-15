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
  ApiForbiddenResponse,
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
  GrammarAttemptIdParamsDto,
  GrammarLessonSlugParamsDto,
  SubmitGrammarAttemptDto,
} from './dto/grammar-requests.dto.js';
import {
  GrammarAttemptDto,
  GrammarAttemptResultDto,
  GrammarLessonDto,
  GrammarLessonSummaryDto,
} from './dto/grammar.dto.js';
import { GrammarService } from './grammar.service.js';

const { passPercent, pointsPerCorrect, firstPassBonus } = gameConfig.grammar;

const INVALID_SLUG = {
  type: ErrorResponseDto,
  description: 'VALIDATION_ERROR: `slug` inválido.',
};
const LESSON_NOT_FOUND = {
  type: ErrorResponseDto,
  description: 'GRAMMAR_LESSON_NOT_FOUND: la lección no existe.',
};
const LESSON_LOCKED = {
  type: ErrorResponseDto,
  description:
    'GRAMMAR_LESSON_LOCKED: la lección está bloqueada (aún no se aprobó la anterior).',
};

@ApiTags('grammar')
@Controller('grammar')
export class GrammarController {
  constructor(private readonly grammar: GrammarService) {}

  @Get('lessons')
  @ApiOperation({
    summary: 'Camino de lecciones de gramática, con su estado',
    description: `Lecciones ordenadas por \`order\`. La primera está abierta; cada una se abre al aprobar la anterior (${passPercent} % de aciertos o más).`,
  })
  @ApiOkResponse({ type: [GrammarLessonSummaryDto] })
  list(@CurrentUser() user: User): Promise<GrammarLessonSummaryDto[]> {
    return this.grammar.list(user);
  }

  @Get('lessons/:slug')
  @ApiOperation({
    summary: 'Una lección: explicación, tabla y ejemplos',
  })
  @ApiOkResponse({ type: GrammarLessonDto })
  @ApiBadRequestResponse(INVALID_SLUG)
  @ApiForbiddenResponse(LESSON_LOCKED)
  @ApiNotFoundResponse(LESSON_NOT_FOUND)
  detail(
    @CurrentUser() user: User,
    @Param() { slug }: GrammarLessonSlugParamsDto,
  ): Promise<GrammarLessonDto> {
    return this.grammar.detail(user, slug);
  }

  @Post('lessons/:slug/attempts')
  @ApiOperation({
    summary: 'Empieza un intento de la lección',
    description:
      'Devuelve los ejercicios sin respuestas: las opciones de `choice` y las palabras de `order` van barajadas y con ids opacos propios del intento. Cada llamada crea un intento nuevo.',
  })
  @ApiCreatedResponse({ type: GrammarAttemptDto })
  @ApiBadRequestResponse(INVALID_SLUG)
  @ApiForbiddenResponse(LESSON_LOCKED)
  @ApiNotFoundResponse(LESSON_NOT_FOUND)
  startAttempt(
    @CurrentUser() user: User,
    @Param() { slug }: GrammarLessonSlugParamsDto,
  ): Promise<GrammarAttemptDto> {
    return this.grammar.startAttempt(user, slug);
  }

  @Post('attempts/:id/submit')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Envía las respuestas del intento y lo corrige',
    description: `Una respuesta por ejercicio: \`optionId\` en \`choice\`; \`wordIds\` en \`order\`, con todas las palabras en el orden armado. Un \`order\` es correcto si la frase (en minúsculas, con espacios simples y sin puntuación final) es la esperada u otro orden aceptado. Se aprueba con ${passPercent} % o más. Puntos: ${pointsPerCorrect} por acierto, más ${firstPassBonus} la primera vez que se aprueba la lección.`,
  })
  @ApiOkResponse({ type: GrammarAttemptResultDto })
  @ApiBadRequestResponse({
    type: ErrorResponseDto,
    description:
      'VALIDATION_ERROR: datos inválidos, falta o sobra una respuesta, un id que no es del intento, o un `order` que no usa cada palabra exactamente una vez.',
  })
  @ApiNotFoundResponse({
    type: ErrorResponseDto,
    description:
      'GRAMMAR_ATTEMPT_NOT_FOUND: el intento no existe o no es del usuario.',
  })
  @ApiConflictResponse({
    type: ErrorResponseDto,
    description: 'GRAMMAR_ATTEMPT_SUBMITTED: el intento ya se envió.',
  })
  submit(
    @CurrentUser() user: User,
    @Param() { id }: GrammarAttemptIdParamsDto,
    @Body() body: SubmitGrammarAttemptDto,
  ): Promise<GrammarAttemptResultDto> {
    return this.grammar.submit(user, id, body);
  }
}
