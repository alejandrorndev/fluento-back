import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNoContentResponse,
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
  CreateMyWordDto,
  ListMyWordsQueryDto,
  MyWordIdParamsDto,
  UpdateMyWordDto,
} from './dto/my-word.dto.js';
import { CreatedMyWordDto, WordDto, WordPageDto } from './dto/word.dto.js';
import { MyWordsService } from './my-words.service.js';

const INVALID_INPUT = {
  type: ErrorResponseDto,
  description:
    'VALIDATION_ERROR: datos inválidos (campos, largos, llaves en `term` o `exampleEn`, o un `exampleEn` que no contiene `term`).',
};
const NOT_FOUND = {
  type: ErrorResponseDto,
  description:
    'WORD_NOT_FOUND: la palabra no existe, es del seed o es de otro usuario.',
};
const ALREADY_EXISTS =
  'WORD_ALREADY_EXISTS: el usuario ya tiene una palabra propia con ese `term` (sin distinguir mayúsculas).';

@ApiTags('content')
@Controller('my-words')
export class MyWordsController {
  constructor(private readonly myWords: MyWordsService) {}

  @Get()
  @ApiOperation({
    summary: 'Palabras propias del usuario, con su progreso',
    description:
      'Paginadas y ordenadas como `GET /words`, con los mismos filtros salvo el tema (todas están en "Mis palabras"). Cada una trae `isMine: true`.',
  })
  @ApiOkResponse({ type: WordPageDto })
  @ApiBadRequestResponse({
    type: ErrorResponseDto,
    description: 'VALIDATION_ERROR: parámetros inválidos.',
  })
  list(
    @CurrentUser() user: User,
    @Query() query: ListMyWordsQueryDto,
  ): Promise<WordPageDto> {
    return this.myWords.list(user.id, query);
  }

  @Post()
  @ApiOperation({
    summary: 'Agrega una palabra propia',
    description: `Va al tema "Mis palabras" (\`my-words\`) y entra al estudio con prioridad sobre las palabras nuevas del seed. Máximo ${gameConfig.myWords.max} por usuario.`,
  })
  @ApiCreatedResponse({ type: CreatedMyWordDto })
  @ApiBadRequestResponse(INVALID_INPUT)
  @ApiConflictResponse({
    type: ErrorResponseDto,
    description: `${ALREADY_EXISTS} MY_WORDS_LIMIT_REACHED: el usuario ya tiene ${gameConfig.myWords.max} palabras propias.`,
  })
  create(
    @CurrentUser() user: User,
    @Body() body: CreateMyWordDto,
  ): Promise<CreatedMyWordDto> {
    return this.myWords.create(user, body);
  }

  @Patch(':id')
  @ApiOperation({
    summary: 'Edita una palabra propia',
    description:
      'Solo cambian los campos enviados. El progreso de la palabra se conserva.',
  })
  @ApiOkResponse({ type: WordDto })
  @ApiBadRequestResponse(INVALID_INPUT)
  @ApiNotFoundResponse(NOT_FOUND)
  @ApiConflictResponse({ type: ErrorResponseDto, description: ALREADY_EXISTS })
  update(
    @CurrentUser() user: User,
    @Param() { id }: MyWordIdParamsDto,
    @Body() body: UpdateMyWordDto,
  ): Promise<WordDto> {
    return this.myWords.update(user, id, body);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Borra una palabra propia y su progreso',
    description:
      'Borra también su progreso (`user_words`). Los intentos históricos de sesiones pasadas se conservan sin la palabra; en esas sesiones se muestra como "(palabra borrada)".',
  })
  @ApiNoContentResponse({ description: 'Borrada.' })
  @ApiBadRequestResponse({
    type: ErrorResponseDto,
    description: 'VALIDATION_ERROR: `id` no es un UUID.',
  })
  @ApiNotFoundResponse(NOT_FOUND)
  @ApiConflictResponse({
    type: ErrorResponseDto,
    description:
      'WORD_IN_USE: la palabra está en la sesión de estudio abierta o en el ejercicio vigente de la partida de Supervivencia abierta.',
  })
  async remove(
    @CurrentUser() user: User,
    @Param() { id }: MyWordIdParamsDto,
  ): Promise<void> {
    await this.myWords.remove(user, id);
  }
}
