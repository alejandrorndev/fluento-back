import { PasswordHasher } from './password-hasher.js';

describe('PasswordHasher', () => {
  const hasher = new PasswordHasher();

  it('usa argon2id con sal: dos hashes de la misma contraseña difieren', async () => {
    const first = await hasher.hash('secreto-largo');
    const second = await hasher.hash('secreto-largo');

    expect(first).toMatch(/^\$argon2id\$/);
    expect(first).not.toBe(second);
    expect(first).not.toContain('secreto-largo');
  });

  it('verifica la contraseña correcta y rechaza otra', async () => {
    const hash = await hasher.hash('secreto-largo');

    await expect(hasher.verify(hash, 'secreto-largo')).resolves.toBe(true);
    await expect(hasher.verify(hash, 'Secreto-largo')).resolves.toBe(false);
  });

  it('un hash inválido no lanza: responde false', async () => {
    await expect(hasher.verify('no-es-un-hash', 'x')).resolves.toBe(false);
  });

  it('verifyNobody siempre responde false', async () => {
    await expect(hasher.verifyNobody('fluento-sin-usuario')).resolves.toBe(
      false,
    );
    await expect(hasher.verifyNobody('otra')).resolves.toBe(false);
  });
});
