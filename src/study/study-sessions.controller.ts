import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Res,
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
import type { Response } from 'express';
import { ErrorResponseDto } from '../common/errors/error-response.dto.js';
import { CurrentUser } from '../users/current-user.decorator.js';
import type { User } from '../users/user.entity.js';
import {
  CreateStudySessionDto,
  SessionIdParamsDto,
  SubmitAnswerDto,
} from './dto/study-requests.dto.js';
import {
  AnswerResultDto,
  CompleteSessionResponseDto,
  StudySessionDto,
} from './dto/study-session.dto.js';
import { StudySessionsService } from './study-sessions.service.js';

const SESSION_NOT_FOUND = {
  type: ErrorResponseDto,
  description: 'SESSION_NOT_FOUND: la sesión no existe o no es del usuario.',
};
const INVALID_INPUT = {
  type: ErrorResponseDto,
  description: 'VALIDATION_ERROR: datos inválidos.',
};

@ApiTags('study')
@Controller('study-sessions')
export class StudySessionsController {
  constructor(private readonly sessions: StudySessionsService) {}

  @Post()
  @ApiOperation({
    summary: 'Empieza una sesión de estudio, o devuelve la que está abierta',
  })
  @ApiCreatedResponse({ type: StudySessionDto, description: 'Sesión nueva.' })
  @ApiOkResponse({
    type: StudySessionDto,
    description: 'Ya había una sesión abierta; se devuelve esa.',
  })
  @ApiBadRequestResponse(INVALID_INPUT)
  @ApiNotFoundResponse({
    type: ErrorResponseDto,
    description: 'TOPIC_NOT_FOUND: el tema no existe.',
  })
  @ApiConflictResponse({
    type: ErrorResponseDto,
    description:
      'NOTHING_TO_STUDY: la sesión saldría vacía. `details.reason`: ' +
      '`up-to-date` (sin repasos y con el cupo diario cumplido), ' +
      '`level-exhausted` (quedaba cupo pero no hay palabras disponibles sin empezar de su nivel o inferiores, del tema si se pidió uno), ' +
      '`extra-limit` (en `extra`, ya se alcanzó el tope diario de nuevas extra), ' +
      '`no-challenge` (en `challenge`, no quedan palabras sin empezar del nivel siguiente) o ' +
      '`challenge-limit` (en `challenge`, ya se vieron hoy las palabras reto del día; vuelve a haber al día siguiente, en la zona horaria del usuario).',
  })
  async start(
    @CurrentUser() user: User,
    @Body() body: CreateStudySessionDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<StudySessionDto> {
    const { session, created } = await this.sessions.start(user, {
      topicId: body?.topicId,
      mode: body?.mode,
    });
    response.status(created ? HttpStatus.CREATED : HttpStatus.OK);
    return session;
  }

  @Get(':id')
  @ApiOperation({ summary: 'Una sesión de estudio con sus ejercicios' })
  @ApiOkResponse({ type: StudySessionDto })
  @ApiBadRequestResponse(INVALID_INPUT)
  @ApiNotFoundResponse(SESSION_NOT_FOUND)
  get(
    @CurrentUser() user: User,
    @Param() { id }: SessionIdParamsDto,
  ): Promise<StudySessionDto> {
    return this.sessions.get(user, id);
  }

  @Post(':id/answers')
  @ApiOperation({ summary: 'Responde un ejercicio de la sesión' })
  @ApiCreatedResponse({ type: AnswerResultDto })
  @ApiBadRequestResponse({
    type: ErrorResponseDto,
    description:
      'VALIDATION_ERROR: datos inválidos, respuesta vacía o, en `choice`, un id que no es una de las opciones.',
  })
  @ApiNotFoundResponse({
    type: ErrorResponseDto,
    description:
      'SESSION_NOT_FOUND: la sesión no existe. EXERCISE_NOT_FOUND: el ejercicio no es de la sesión.',
  })
  @ApiConflictResponse({
    type: ErrorResponseDto,
    description:
      'EXERCISE_ALREADY_ANSWERED: el ejercicio ya fue respondido. SESSION_ALREADY_COMPLETED: la sesión está cerrada.',
  })
  answer(
    @CurrentUser() user: User,
    @Param() { id }: SessionIdParamsDto,
    @Body() body: SubmitAnswerDto,
  ): Promise<AnswerResultDto> {
    return this.sessions.answer(user, id, body);
  }

  @Post(':id/complete')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Cierra la sesión y devuelve el resumen' })
  @ApiOkResponse({
    type: CompleteSessionResponseDto,
    description:
      'Resumen. Si la sesión ya estaba completada, devuelve el mismo resumen.',
  })
  @ApiBadRequestResponse(INVALID_INPUT)
  @ApiNotFoundResponse(SESSION_NOT_FOUND)
  @ApiConflictResponse({
    type: ErrorResponseDto,
    description: 'SESSION_NOT_FINISHED: quedan ejercicios sin responder.',
  })
  complete(
    @CurrentUser() user: User,
    @Param() { id }: SessionIdParamsDto,
  ): Promise<CompleteSessionResponseDto> {
    return this.sessions.complete(user, id);
  }
}
