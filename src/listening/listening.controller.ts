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
  ListeningSessionIdParamsDto,
  SubmitListeningAnswerDto,
} from './dto/listening-requests.dto.js';
import {
  ListeningAnswerResponseDto,
  ListeningCompleteResultDto,
  ListeningSessionDto,
} from './dto/listening.dto.js';
import { ListeningService } from './listening.service.js';

const {
  items,
  chooseItems,
  dictationItems,
  pointsChoose,
  pointsDictation,
  perfectBonus,
} = gameConfig.listening;

const SESSION_NOT_FOUND = {
  type: ErrorResponseDto,
  description:
    'LISTENING_SESSION_NOT_FOUND: la sesión no existe o no es del usuario.',
};
const SESSION_FINISHED = {
  type: ErrorResponseDto,
  description:
    'LISTENING_SESSION_FINISHED: la sesión ya terminó (completada o abandonada).',
};
const INVALID_ID = {
  type: ErrorResponseDto,
  description: 'VALIDATION_ERROR: `id` inválido.',
};

@ApiTags('listening')
@Controller('listening/sessions')
export class ListeningController {
  constructor(private readonly listening: ListeningService) {}

  @Post()
  @ApiOperation({
    summary: 'Empieza una sesión de Escuchar',
    description: `${items} ítems (${chooseItems} \`choose\` y ${dictationItems} \`dictation\`, mezclados) con las palabras que el usuario ya estudió (primero las de repaso) y, si faltan, palabras del seed de su nivel. Si había una sesión activa, la abandona sin puntos.`,
  })
  @ApiCreatedResponse({ type: ListeningSessionDto })
  @ApiConflictResponse({
    type: ErrorResponseDto,
    description: `LISTENING_NOT_ENOUGH_WORDS: no hay ${items} palabras para la sesión.`,
  })
  start(@CurrentUser() user: User): Promise<ListeningSessionDto> {
    return this.listening.start(user);
  }

  @Get(':id')
  @ApiOperation({
    summary: 'Una sesión de Escuchar, para retomarla',
    description:
      'Los ítems con los mismos ids y, en los ya respondidos, su resultado.',
  })
  @ApiOkResponse({ type: ListeningSessionDto })
  @ApiBadRequestResponse(INVALID_ID)
  @ApiNotFoundResponse(SESSION_NOT_FOUND)
  get(
    @CurrentUser() user: User,
    @Param() { id }: ListeningSessionIdParamsDto,
  ): Promise<ListeningSessionDto> {
    return this.listening.get(user, id);
  }

  @Post(':id/answers')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Responde un ítem',
    description: `\`optionId\` en un \`choose\` y \`text\` en un \`dictation\` (vacío si no lo entendió: queda como \`skipped\`, 0 puntos y sin contar como fallo). Vale ${pointsChoose} (\`choose\`) u ${pointsDictation} (\`dictation\`, \`almost\` incluido) si es correcto. Los puntos se acreditan al instante (\`progress\`), y cualquier respuesta, también incorrecta, cuenta como actividad del día (racha y bono diario).`,
  })
  @ApiOkResponse({ type: ListeningAnswerResponseDto })
  @ApiBadRequestResponse({
    type: ErrorResponseDto,
    description:
      'VALIDATION_ERROR: datos inválidos, un `itemId` u `optionId` que no son de la sesión, o el campo que no corresponde al tipo del ítem.',
  })
  @ApiNotFoundResponse(SESSION_NOT_FOUND)
  @ApiConflictResponse({
    type: ErrorResponseDto,
    description:
      'LISTENING_ITEM_ALREADY_ANSWERED: el ítem ya se respondió. LISTENING_SESSION_FINISHED: la sesión ya terminó.',
  })
  answer(
    @CurrentUser() user: User,
    @Param() { id }: ListeningSessionIdParamsDto,
    @Body() body: SubmitListeningAnswerDto,
  ): Promise<ListeningAnswerResponseDto> {
    return this.listening.answer(user, id, body);
  }

  @Post(':id/complete')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Completa la sesión',
    description: `Se puede en cualquier momento: los ítems sin responder cuentan como incorrectos. Los puntos de los ítems ya se acreditaron al responder: completar solo acredita el bono de ${perfectBonus} si la sesión es perfecta, y trae los logros nuevos.`,
  })
  @ApiOkResponse({ type: ListeningCompleteResultDto })
  @ApiBadRequestResponse(INVALID_ID)
  @ApiNotFoundResponse(SESSION_NOT_FOUND)
  @ApiConflictResponse(SESSION_FINISHED)
  complete(
    @CurrentUser() user: User,
    @Param() { id }: ListeningSessionIdParamsDto,
  ): Promise<ListeningCompleteResultDto> {
    return this.listening.complete(user, id);
  }
}
