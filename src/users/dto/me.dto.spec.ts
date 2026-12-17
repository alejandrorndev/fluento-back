import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import type { User } from '../user.entity.js';
import { toMeDto, toMeSummary, UpdateMeDto } from './me.dto.js';

const errorsFor = async (body: object) =>
  (await validate(plainToInstance(UpdateMeDto, body))).map((e) => e.property);

describe('UpdateMeDto', () => {
  it.each(['A1', 'A2', 'B1', 'B2'])('acepta %s', async (cefrLevel) => {
    await expect(errorsFor({ cefrLevel })).resolves.toEqual([]);
  });

  it.each([['C1'], ['C2'], ['a1'], [''], [1], [null]])(
    'rechaza %p',
    async (cefrLevel) => {
      await expect(errorsFor({ cefrLevel })).resolves.toEqual(['cefrLevel']);
    },
  );

  it('sin name ni cefrLevel: exige cefrLevel', async () => {
    await expect(errorsFor({})).resolves.toEqual(['cefrLevel']);
  });

  it('acepta solo name, recortado, de 2 a 30 caracteres', async () => {
    await expect(errorsFor({ name: 'Ana' })).resolves.toEqual([]);
    await expect(errorsFor({ name: 'A'.repeat(30) })).resolves.toEqual([]);
    expect(plainToInstance(UpdateMeDto, { name: '  Ana  ' }).name).toBe('Ana');
  });

  it('acepta name y cefrLevel juntos', async () => {
    await expect(errorsFor({ name: 'Ana', cefrLevel: 'A2' })).resolves.toEqual(
      [],
    );
  });

  it.each([[''], ['A'], ['   A   '], ['A'.repeat(31)], [7], [null]])(
    'rechaza el nombre %p',
    async (name) => {
      await expect(errorsFor({ name })).resolves.toEqual(['name']);
    },
  );

  it('con name, un cefrLevel inválido sigue fallando', async () => {
    await expect(errorsFor({ name: 'Ana', cefrLevel: 'C1' })).resolves.toEqual([
      'cefrLevel',
    ]);
  });
});

describe('toMeDto', () => {
  const base = {
    id: 'u-1',
    name: 'Estudiante',
    cefrLevel: 'B1',
    levelSource: 'default',
    kind: 'guest',
    email: null,
    recoveryCodeHash: null,
    passwordHash: null,
  } as User;

  it('levelChosen es false si nunca eligió nivel', () => {
    expect(toMeDto({ ...base, levelChosenAt: null })).toEqual({
      name: 'Estudiante',
      cefrLevel: 'B1',
      levelChosen: false,
      levelSource: 'default',
      levelChosenAt: null,
      kind: 'guest',
      email: null,
      hasRecoveryCode: false,
    });
  });

  it('expone kind, email y si tiene código, nunca los hashes', () => {
    const dto = toMeDto({
      ...base,
      levelChosenAt: null,
      kind: 'registered',
      email: 'ana@example.com',
      recoveryCodeHash: 'abc',
      passwordHash: 'secreto',
    });

    expect(dto).toMatchObject({
      kind: 'registered',
      email: 'ana@example.com',
      hasRecoveryCode: true,
    });
    expect(JSON.stringify(dto)).not.toContain('secreto');
    expect(JSON.stringify(dto)).not.toContain('abc');
  });

  it('toMeSummary solo trae nombre, nivel y levelChosen (panel)', () => {
    expect(toMeSummary({ ...base, levelChosenAt: null })).toEqual({
      name: 'Estudiante',
      cefrLevel: 'B1',
      levelChosen: false,
    });
  });

  it('levelChosen es true si ya lo eligió, con levelChosenAt en ISO y su origen', () => {
    expect(
      toMeDto({
        ...base,
        levelSource: 'placement',
        levelChosenAt: new Date('2026-12-10T15:00:00Z'),
      }),
    ).toMatchObject({
      levelChosen: true,
      levelSource: 'placement',
      levelChosenAt: '2026-12-10T15:00:00.000Z',
    });
  });

  it('levelSource es null si la fila no lo tiene', () => {
    expect(
      toMeDto({ ...base, levelSource: null, levelChosenAt: null }),
    ).toMatchObject({ levelSource: null });
  });
});
