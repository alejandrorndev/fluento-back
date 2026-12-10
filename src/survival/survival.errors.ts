import { HttpStatus } from '@nestjs/common';
import { AppError, ErrorCode } from '../common/errors/app-error.js';
import { gameConfig } from '../common/game.config.js';

/** Errores previstos de Supervivencia (fase 2, corte 6). */
export const SurvivalErrors = {
  locked: (startedWords: number) =>
    new AppError(
      HttpStatus.CONFLICT,
      ErrorCode.SURVIVAL_LOCKED,
      `Supervivencia se desbloquea al empezar ${gameConfig.survival.unlockStartedWords} palabras (llevas ${startedWords}).`,
    ),
  runNotFound: () =>
    new AppError(
      HttpStatus.NOT_FOUND,
      ErrorCode.SURVIVAL_RUN_NOT_FOUND,
      'La partida de Supervivencia no existe.',
    ),
  runFinished: () =>
    new AppError(
      HttpStatus.CONFLICT,
      ErrorCode.SURVIVAL_RUN_FINISHED,
      'La partida ya terminó.',
    ),
  exerciseAlreadyAnswered: () =>
    new AppError(
      HttpStatus.CONFLICT,
      ErrorCode.EXERCISE_ALREADY_ANSWERED,
      'Ese ejercicio ya fue respondido o no es el ejercicio vigente de la partida.',
    ),
};
