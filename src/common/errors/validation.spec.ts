import { ValidateNested, IsString } from 'class-validator';
import { Type } from 'class-transformer';
import { ValidationError } from './app-error.js';
import { createValidationPipe } from './validation.js';

class ChildDto {
  @IsString()
  name: string;
}

class ParentDto {
  @ValidateNested()
  @Type(() => ChildDto)
  child: ChildDto;
}

describe('createValidationPipe', () => {
  const pipe = createValidationPipe();
  const metadata = { type: 'body', metatype: ParentDto } as const;

  it('nombra los campos anidados con puntos', async () => {
    const result = pipe.transform({ child: { name: 1 } }, metadata);

    await expect(result).rejects.toBeInstanceOf(ValidationError);
    await expect(result).rejects.toMatchObject({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      details: [{ field: 'child.name', messages: [expect.any(String)] }],
    });
  });

  it('transforma la entrada válida a la clase del DTO', async () => {
    const result: unknown = await pipe.transform(
      { child: { name: 'a' } },
      metadata,
    );

    expect(result).toBeInstanceOf(ParentDto);
  });
});
