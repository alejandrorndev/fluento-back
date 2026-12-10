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
      'Palabras con el progreso del usuario, con filtros por tema, nivel y caja',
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
    return this.wordsService.list(user.id, query);
  }
}
