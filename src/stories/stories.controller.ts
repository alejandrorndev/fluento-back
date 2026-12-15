import { Controller, Get, Param, Post } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ErrorResponseDto } from '../common/errors/error-response.dto.js';
import { CurrentUser } from '../users/current-user.decorator.js';
import type { User } from '../users/user.entity.js';
import { StorySlugParamsDto } from './dto/story-requests.dto.js';
import {
  StoryDetailDto,
  StoryRunDto,
  StorySummaryDto,
} from './dto/stories.dto.js';
import { StoriesService } from './stories.service.js';

const INVALID_SLUG = {
  type: ErrorResponseDto,
  description: 'VALIDATION_ERROR: `slug` inválido.',
};
const STORY_NOT_FOUND = {
  type: ErrorResponseDto,
  description: 'STORY_NOT_FOUND: la historia no existe.',
};

@ApiTags('stories')
@Controller('stories')
export class StoriesController {
  constructor(private readonly stories: StoriesService) {}

  @Get()
  @ApiOperation({
    summary: 'Catálogo de historias, con los finales descubiertos',
    description:
      'Historias ordenadas por `order`. Todas se pueden leer; `recommended` marca las del nivel del usuario.',
  })
  @ApiOkResponse({ type: [StorySummaryDto] })
  list(@CurrentUser() user: User): Promise<StorySummaryDto[]> {
    return this.stories.list(user);
  }

  @Get(':slug')
  @ApiOperation({
    summary: 'Una historia, con sus finales descubiertos',
    description:
      'Los finales que el usuario no ha descubierto solo se cuentan (`endingsTotal`), sin título.',
  })
  @ApiOkResponse({ type: StoryDetailDto })
  @ApiBadRequestResponse(INVALID_SLUG)
  @ApiNotFoundResponse(STORY_NOT_FOUND)
  detail(
    @CurrentUser() user: User,
    @Param() { slug }: StorySlugParamsDto,
  ): Promise<StoryDetailDto> {
    return this.stories.detail(user, slug);
  }

  @Post(':slug/runs')
  @ApiOperation({
    summary: 'Empieza una lectura de la historia',
    description:
      'Crea una lectura en el primer nodo, con las opciones de la pregunta y de la decisión barajadas y con ids opacos, sin la respuesta ni los destinos. Si había una lectura activa de esta historia, se abandona (sin puntos ni progreso).',
  })
  @ApiCreatedResponse({ type: StoryRunDto })
  @ApiBadRequestResponse(INVALID_SLUG)
  @ApiNotFoundResponse(STORY_NOT_FOUND)
  startRun(
    @CurrentUser() user: User,
    @Param() { slug }: StorySlugParamsDto,
  ): Promise<StoryRunDto> {
    return this.stories.startRun(user, slug);
  }
}
