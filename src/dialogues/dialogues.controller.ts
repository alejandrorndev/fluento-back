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
import { DialogueSlugParamsDto } from './dto/dialogue-requests.dto.js';
import {
  DialogueDetailDto,
  DialogueRunDto,
  DialogueSummaryDto,
} from './dto/dialogues.dto.js';
import { DialoguesService } from './dialogues.service.js';

const INVALID_SLUG = {
  type: ErrorResponseDto,
  description: 'VALIDATION_ERROR: `slug` inválido.',
};
const DIALOGUE_NOT_FOUND = {
  type: ErrorResponseDto,
  description: 'DIALOGUE_NOT_FOUND: el diálogo no existe.',
};

@ApiTags('dialogues')
@Controller('dialogues')
export class DialoguesController {
  constructor(private readonly dialogues: DialoguesService) {}

  @Get()
  @ApiOperation({
    summary: 'Catálogo de diálogos, con el progreso del usuario',
    description:
      'Diálogos ordenados por `order`. Todos se pueden jugar; `recommended` marca los del nivel del usuario.',
  })
  @ApiOkResponse({ type: [DialogueSummaryDto] })
  list(@CurrentUser() user: User): Promise<DialogueSummaryDto[]> {
    return this.dialogues.list(user);
  }

  @Get(':slug')
  @ApiOperation({ summary: 'Un diálogo, con su objetivo' })
  @ApiOkResponse({ type: DialogueDetailDto })
  @ApiBadRequestResponse(INVALID_SLUG)
  @ApiNotFoundResponse(DIALOGUE_NOT_FOUND)
  detail(
    @CurrentUser() user: User,
    @Param() { slug }: DialogueSlugParamsDto,
  ): Promise<DialogueDetailDto> {
    return this.dialogues.detail(user, slug);
  }

  @Post(':slug/runs')
  @ApiOperation({
    summary: 'Empieza una partida del diálogo',
    description:
      'Crea una partida en el primer nodo, con las 3 opciones barajadas y con ids opacos, sin calidad ni feedback. Si había una partida activa de este diálogo, se abandona (sin puntos ni progreso).',
  })
  @ApiCreatedResponse({ type: DialogueRunDto })
  @ApiBadRequestResponse(INVALID_SLUG)
  @ApiNotFoundResponse(DIALOGUE_NOT_FOUND)
  startRun(
    @CurrentUser() user: User,
    @Param() { slug }: DialogueSlugParamsDto,
  ): Promise<DialogueRunDto> {
    return this.dialogues.startRun(user, slug);
  }
}
