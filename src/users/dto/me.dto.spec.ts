import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import type { User } from '../user.entity.js';
import { toMeDto, UpdateMeDto } from './me.dto.js';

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

  it('exige cefrLevel', async () => {
    await expect(errorsFor({})).resolves.toEqual(['cefrLevel']);
  });
});

describe('toMeDto', () => {
  const base = { id: 'u-1', name: 'Estudiante', cefrLevel: 'B1' } as User;

  it('levelChosen es false si nunca eligió nivel', () => {
    expect(toMeDto({ ...base, levelChosenAt: null })).toEqual({
      name: 'Estudiante',
      cefrLevel: 'B1',
      levelChosen: false,
    });
  });

  it('levelChosen es true si ya lo eligió', () => {
    expect(toMeDto({ ...base, levelChosenAt: new Date() })).toMatchObject({
      levelChosen: true,
    });
  });
});
