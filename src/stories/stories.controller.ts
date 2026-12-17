import { Controller, Get, Param, Post } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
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
const CONTENT_LEVEL_LOCKED = {
  type: ErrorResponseDto,
  description:
    'CONTENT_LEVEL_LOCKED: está dos o más niveles por encima del usuario (`levelState = locked`); `details.requiredLevel` es el nivel del usuario con el que deja de estar bloqueado (pasa a reto): el anterior al suyo. Una lectura ya activa se puede terminar.',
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
      'Historias ordenadas por `order`, con `levelState` según el nivel del usuario (`locked` no se puede empezar); `recommended` marca las de su nivel.',
  })
  @ApiOkResponse({ type: [StorySummaryDto] })
  list(@CurrentUser() user: User): Promise<StorySummaryDto[]> {
    return this.stories.list(user);
  }

  @Get(':slug')
  @ApiOperation({
    summary: 'Una historia, con sus finales descubiertos',
    description:
      'Los finales que el usuario no ha descubierto solo se cuentan (`endingsTotal`), sin título. También responde 200 si la historia está `locked` (el cliente muestra el candado).',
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
      'Crea una lectura en el primer nodo, con las opciones de la pregunta y de la decisión barajadas y con ids opacos, sin la respuesta ni los destinos. Si había una lectura activa de esta historia, se abandona (sin puntos ni progreso). 403 si la historia está `locked`.',
  })
  @ApiCreatedResponse({ type: StoryRunDto })
  @ApiBadRequestResponse(INVALID_SLUG)
  @ApiForbiddenResponse(CONTENT_LEVEL_LOCKED)
  @ApiNotFoundResponse(STORY_NOT_FOUND)
  startRun(
    @CurrentUser() user: User,
    @Param() { slug }: StorySlugParamsDto,
  ): Promise<StoryRunDto> {
    return this.stories.startRun(user, slug);
  }
}
