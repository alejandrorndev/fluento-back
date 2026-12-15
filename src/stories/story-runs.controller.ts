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
  StoryRunIdParamsDto,
  SubmitStoryOptionDto,
} from './dto/story-requests.dto.js';
import {
  StoryAnswerResultDto,
  StoryDecisionResultDto,
  StoryRunDto,
} from './dto/stories.dto.js';
import { StoriesService } from './stories.service.js';

const { pointsPerCorrect, newEndingBonus } = gameConfig.stories;

const RUN_NOT_FOUND = {
  type: ErrorResponseDto,
  description: 'STORY_RUN_NOT_FOUND: la lectura no existe o no es del usuario.',
};
const RUN_FINISHED = {
  type: ErrorResponseDto,
  description:
    'STORY_RUN_FINISHED: la lectura ya terminó (completada o abandonada).',
};
const INVALID_ID = {
  type: ErrorResponseDto,
  description: 'VALIDATION_ERROR: `id` inválido.',
};

@ApiTags('stories')
@Controller('story-runs')
export class StoryRunsController {
  constructor(private readonly stories: StoriesService) {}

  @Get(':id')
  @ApiOperation({
    summary: 'Estado actual de una lectura, para retomarla',
    description:
      'El nodo actual con sus opciones (los mismos ids que se enviaron antes) y, si la pregunta ya se respondió, su resultado.',
  })
  @ApiOkResponse({ type: StoryRunDto })
  @ApiBadRequestResponse(INVALID_ID)
  @ApiNotFoundResponse(RUN_NOT_FOUND)
  get(
    @CurrentUser() user: User,
    @Param() { id }: StoryRunIdParamsDto,
  ): Promise<StoryRunDto> {
    return this.stories.getRun(user, id);
  }

  @Post(':id/answer')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Responde la pregunta del nodo actual',
    description: `Devuelve si es correcta, la respuesta correcta y la explicación. ${pointsPerCorrect} puntos por acierto, que se suman al total cuando la lectura llega a un final.`,
  })
  @ApiOkResponse({ type: StoryAnswerResultDto })
  @ApiBadRequestResponse({
    type: ErrorResponseDto,
    description:
      'VALIDATION_ERROR: datos inválidos o un `optionId` que no es una opción de la pregunta del nodo actual (o el nodo no tiene pregunta).',
  })
  @ApiNotFoundResponse(RUN_NOT_FOUND)
  @ApiConflictResponse({
    type: ErrorResponseDto,
    description:
      'STORY_QUESTION_ALREADY_ANSWERED: la pregunta del nodo ya se respondió. STORY_RUN_FINISHED: la lectura ya terminó.',
  })
  answer(
    @CurrentUser() user: User,
    @Param() { id }: StoryRunIdParamsDto,
    @Body() body: SubmitStoryOptionDto,
  ): Promise<StoryAnswerResultDto> {
    return this.stories.answer(user, id, body);
  }

  @Post(':id/decide')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Toma una decisión del nodo actual',
    description: `Si el nodo tiene pregunta, hay que responderla antes. Avanza al siguiente nodo; si es un final, suma los puntos de las preguntas más ${newEndingBonus} si el final es nuevo, y trae \`summary\` y los logros nuevos.`,
  })
  @ApiOkResponse({ type: StoryDecisionResultDto })
  @ApiBadRequestResponse({
    type: ErrorResponseDto,
    description:
      'STORY_QUESTION_PENDING: falta responder la pregunta del nodo. VALIDATION_ERROR: datos inválidos o un `optionId` que no es una opción de la decisión del nodo actual.',
  })
  @ApiNotFoundResponse(RUN_NOT_FOUND)
  @ApiConflictResponse(RUN_FINISHED)
  decide(
    @CurrentUser() user: User,
    @Param() { id }: StoryRunIdParamsDto,
    @Body() body: SubmitStoryOptionDto,
  ): Promise<StoryDecisionResultDto> {
    return this.stories.decide(user, id, body);
  }

  @Post(':id/abandon')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Abandona la lectura',
    description: 'Sin puntos ni progreso. Devuelve la lectura abandonada.',
  })
  @ApiOkResponse({ type: StoryRunDto })
  @ApiBadRequestResponse(INVALID_ID)
  @ApiNotFoundResponse(RUN_NOT_FOUND)
  @ApiConflictResponse(RUN_FINISHED)
  abandon(
    @CurrentUser() user: User,
    @Param() { id }: StoryRunIdParamsDto,
  ): Promise<StoryRunDto> {
    return this.stories.abandon(user, id);
  }
}
