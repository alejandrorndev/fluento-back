import { Controller, Get, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ErrorResponseDto } from '../common/errors/error-response.dto.js';
import { CurrentUser } from '../users/current-user.decorator.js';
import type { User } from '../users/user.entity.js';
import { ListWordsQueryDto } from './dto/list-words-query.dto.js';
import { WordPageDto } from './dto/word.dto.js';
import { WordsService } from './words.service.js';

@ApiTags('content')
@Controller('words')
export class WordsController {
  constructor(private readonly wordsService: WordsService) {}

  @Get()
  @ApiOperation({
    summary:
      'Palabras con el progreso del usuario, con filtros por alcance, tema, nivel y caja',
    description:
      'Cada palabra trae `levelState` según el nivel del usuario. `scope` (por defecto `all`) acota a las disponibles (`mine`) o a las empezadas que quedaron dos o más niveles por encima del suyo (`paused`, igual que `today.pausedWords` del panel), y se combina con `cefrLevel` exacto.',
  })
  @ApiOkResponse({ type: WordPageDto })
  @ApiBadRequestResponse({
    type: ErrorResponseDto,
    description: 'VALIDATION_ERROR: parámetros inválidos.',
  })
  @ApiNotFoundResponse({
    type: ErrorResponseDto,
    description: 'TOPIC_NOT_FOUND: el tema no existe.',
  })
  list(
    @CurrentUser() user: User,
    @Query() query: ListWordsQueryDto,
  ): Promise<WordPageDto> {
    return this.wordsService.list(user, query);
  }
}
