import { ApiProperty, ApiPropertyOptional, PickType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsIn,
  IsNotEmpty,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { CEFR_LEVELS, type CefrLevel } from '../../common/cefr-level.js';
import { PARTS_OF_SPEECH, type PartOfSpeech } from '../content.enums.js';
import { cleanText, MY_WORD_LIMITS } from '../my-words.rules.js';
import { ListWordsQueryDto } from './list-words-query.dto.js';

/** Recorta y colapsa espacios en los textos; deja igual lo demás. */
const Clean = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? cleanText(value) : value,
  );

/** Las llaves están reservadas para el marcador `{{…}}` del ejemplo. */
const NO_BRACES = /^[^{}]*$/;
const noBraces = (field: string) =>
  Matches(NO_BRACES, { message: `${field} must not contain { or }` });

const TERM = {
  description:
    'Palabra o expresión en inglés. Única entre las palabras propias del usuario, sin distinguir mayúsculas. Sin llaves.',
  minLength: 1,
  maxLength: MY_WORD_LIMITS.term,
  example: 'kettle',
};
const MEANING = {
  description: 'Significado en español.',
  minLength: 1,
  maxLength: MY_WORD_LIMITS.meaningEs,
  example: 'tetera',
};
const PART_OF_SPEECH = { enum: PARTS_OF_SPEECH, example: 'noun' };
const CEFR = {
  enum: CEFR_LEVELS,
  description: 'Nivel; si no se envía al crear, el del usuario.',
  example: 'A2',
};
const EXAMPLE_EN = {
  type: String,
  nullable: true,
  maxLength: MY_WORD_LIMITS.exampleEn,
  description:
    'Frase de ejemplo en inglés, sin llaves. Debe contener `term` (sin distinguir mayúsculas); se guarda marcando su primera aparición. Vacía o null: sin ejemplo (los ejercicios `write` piden escribir la palabra a partir de su significado).',
  example: 'Put the kettle on, please.',
};
const EXAMPLE_ES = {
  type: String,
  nullable: true,
  maxLength: MY_WORD_LIMITS.exampleEs,
  description: 'Traducción del ejemplo. Vacía o null: sin traducción.',
  example: 'Pon la tetera, por favor.',
};

/** Cuerpo de `POST /my-words`. */
export class CreateMyWordDto {
  @ApiProperty(TERM)
  @Clean()
  @IsString()
  @IsNotEmpty()
  @MaxLength(MY_WORD_LIMITS.term)
  @noBraces('term')
  term: string;

  @ApiProperty(MEANING)
  @Clean()
  @IsString()
  @IsNotEmpty()
  @MaxLength(MY_WORD_LIMITS.meaningEs)
  meaningEs: string;

  @ApiProperty(PART_OF_SPEECH)
  @IsIn(PARTS_OF_SPEECH)
  partOfSpeech: PartOfSpeech;

  @ApiPropertyOptional(CEFR)
  @ValidateIf((_, value) => value !== undefined)
  @IsIn(CEFR_LEVELS)
  cefrLevel?: CefrLevel;

  @ApiPropertyOptional(EXAMPLE_EN)
  @Clean()
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsString()
  @MaxLength(MY_WORD_LIMITS.exampleEn)
  @noBraces('exampleEn')
  exampleEn?: string | null;

  @ApiPropertyOptional(EXAMPLE_ES)
  @Clean()
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsString()
  @MaxLength(MY_WORD_LIMITS.exampleEs)
  exampleEs?: string | null;
}

/**
 * Cuerpo de `PATCH /my-words/:id`: solo los campos que cambian. `exampleEn` y
 * `exampleEs` aceptan null (o vacío) para quitarlos; los demás no aceptan
 * null. Si cambia `term` y no se envía `exampleEn`, el ejemplo guardado debe
 * seguir conteniendo el nuevo `term`.
 */
export class UpdateMyWordDto {
  @ApiPropertyOptional(TERM)
  @Clean()
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @IsNotEmpty()
  @MaxLength(MY_WORD_LIMITS.term)
  @noBraces('term')
  term?: string;

  @ApiPropertyOptional(MEANING)
  @Clean()
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @IsNotEmpty()
  @MaxLength(MY_WORD_LIMITS.meaningEs)
  meaningEs?: string;

  @ApiPropertyOptional(PART_OF_SPEECH)
  @ValidateIf((_, value) => value !== undefined)
  @IsIn(PARTS_OF_SPEECH)
  partOfSpeech?: PartOfSpeech;

  @ApiPropertyOptional({ enum: CEFR_LEVELS, example: 'A2' })
  @ValidateIf((_, value) => value !== undefined)
  @IsIn(CEFR_LEVELS)
  cefrLevel?: CefrLevel;

  @ApiPropertyOptional(EXAMPLE_EN)
  @Clean()
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsString()
  @MaxLength(MY_WORD_LIMITS.exampleEn)
  @noBraces('exampleEn')
  exampleEn?: string | null;

  @ApiPropertyOptional(EXAMPLE_ES)
  @Clean()
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsString()
  @MaxLength(MY_WORD_LIMITS.exampleEs)
  exampleEs?: string | null;
}

/** Filtros y paginación de `GET /my-words`: como `/words`, sin tema. */
export class ListMyWordsQueryDto extends PickType(ListWordsQueryDto, [
  'cefrLevel',
  'box',
  'page',
  'pageSize',
] as const) {}

/** Parámetro `:id` de las rutas de una palabra propia. */
export class MyWordIdParamsDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  id: string;
}
