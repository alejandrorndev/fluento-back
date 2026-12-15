import { HttpStatus } from '@nestjs/common';
import {
  AppError,
  ErrorCode,
  ValidationError,
} from '../common/errors/app-error.js';
import { gameConfig } from '../common/game.config.js';

/** Errores previstos de las palabras propias (fase 2, corte 7). */
export const MyWordsErrors = {
  notFound: () =>
    new AppError(
      HttpStatus.NOT_FOUND,
      ErrorCode.WORD_NOT_FOUND,
      'La palabra no existe o no es tuya.',
    ),
  alreadyExists: (term: string) =>
    new AppError(
      HttpStatus.CONFLICT,
      ErrorCode.WORD_ALREADY_EXISTS,
      `Ya tienes la palabra "${term}" entre tus palabras.`,
    ),
  limitReached: () =>
    new AppError(
      HttpStatus.CONFLICT,
      ErrorCode.MY_WORDS_LIMIT_REACHED,
      `Llegaste al máximo de ${gameConfig.myWords.max} palabras propias.`,
    ),
  inUse: () =>
    new AppError(
      HttpStatus.CONFLICT,
      ErrorCode.WORD_IN_USE,
      'Termina tu sesión o partida antes de borrar esta palabra.',
    ),
  exampleWithoutTerm: () =>
    new ValidationError([
      {
        field: 'exampleEn',
        messages: ['La frase de ejemplo debe contener la palabra.'],
      },
    ]),
};
