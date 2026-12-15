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
  DialogueRunIdParamsDto,
  SubmitDialogueChoiceDto,
} from './dto/dialogue-requests.dto.js';
import { DialogueRunDto, DialogueTurnResultDto } from './dto/dialogues.dto.js';
import { DialoguesService } from './dialogues.service.js';

const { pointsBest, pointsOk, firstCompletionBonus } = gameConfig.dialogues;

const RUN_NOT_FOUND = {
  type: ErrorResponseDto,
  description:
    'DIALOGUE_RUN_NOT_FOUND: la partida no existe o no es del usuario.',
};
const RUN_FINISHED = {
  type: ErrorResponseDto,
  description:
    'DIALOGUE_RUN_FINISHED: la partida ya terminó (completada o abandonada).',
};
const INVALID_ID = {
  type: ErrorResponseDto,
  description: 'VALIDATION_ERROR: `id` inválido.',
};

@ApiTags('dialogues')
@Controller('dialogue-runs')
export class DialogueRunsController {
  constructor(private readonly dialogues: DialoguesService) {}

  @Get(':id')
  @ApiOperation({
    summary: 'Estado actual de una partida, para retomarla',
    description:
      'El nodo actual con sus opciones (mismos ids que se enviaron antes) mientras la partida está activa.',
  })
  @ApiOkResponse({ type: DialogueRunDto })
  @ApiBadRequestResponse(INVALID_ID)
  @ApiNotFoundResponse(RUN_NOT_FOUND)
  get(
    @CurrentUser() user: User,
    @Param() { id }: DialogueRunIdParamsDto,
  ): Promise<DialogueRunDto> {
    return this.dialogues.getRun(user, id);
  }

  @Post(':id/choices')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Elige una opción del nodo actual',
    description: `Devuelve la calidad y el feedback de la opción, la mejor opción del turno y el siguiente nodo. Puntos por turno: ${pointsBest} por \`best\`, ${pointsOk} por \`ok\` y 0 por \`wrong\`; se suman al total cuando la partida se completa, más ${firstCompletionBonus} la primera vez que se completa el diálogo. En el turno que llega al final trae \`summary\` y los logros nuevos.`,
  })
  @ApiOkResponse({ type: DialogueTurnResultDto })
  @ApiBadRequestResponse({
    type: ErrorResponseDto,
    description:
      'VALIDATION_ERROR: datos inválidos o un `choiceId` que no es una opción del nodo actual.',
  })
  @ApiNotFoundResponse(RUN_NOT_FOUND)
  @ApiConflictResponse(RUN_FINISHED)
  choose(
    @CurrentUser() user: User,
    @Param() { id }: DialogueRunIdParamsDto,
    @Body() body: SubmitDialogueChoiceDto,
  ): Promise<DialogueTurnResultDto> {
    return this.dialogues.choose(user, id, body);
  }

  @Post(':id/abandon')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Abandona la partida',
    description: 'Sin puntos ni progreso. Devuelve la partida abandonada.',
  })
  @ApiOkResponse({ type: DialogueRunDto })
  @ApiBadRequestResponse(INVALID_ID)
  @ApiNotFoundResponse(RUN_NOT_FOUND)
  @ApiConflictResponse(RUN_FINISHED)
  abandon(
    @CurrentUser() user: User,
    @Param() { id }: DialogueRunIdParamsDto,
  ): Promise<DialogueRunDto> {
    return this.dialogues.abandon(user, id);
  }
}
