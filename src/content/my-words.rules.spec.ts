import {
  applyMyWordInput,
  cleanOptionalText,
  cleanText,
  markTermInExample,
  type MyWordFields,
} from './my-words.rules.js';

describe('markTermInExample', () => {
  it('marca la primera aparición sin distinguir mayúsculas y conserva cómo está escrita', () => {
    expect(markTermInExample('Kettle first, then the kettle.', 'kettle')).toBe(
      '{{Kettle}} first, then the kettle.',
    );
  });

  it('marca expresiones de varias palabras', () => {
    expect(markTermInExample('Please follow up on that.', 'Follow Up')).toBe(
      'Please {{follow up}} on that.',
    );
  });

  it('prefiere una aparición como palabra completa', () => {
    expect(markTermInExample('The category of the cat.', 'cat')).toBe(
      'The category of the {{cat}}.',
    );
  });

  it('si solo aparece dentro de otra palabra, marca esa', () => {
    expect(markTermInExample('We booked it.', 'book')).toBe(
      'We {{book}}ed it.',
    );
  });

  it('escapa los caracteres especiales de term', () => {
    expect(markTermInExample('Is it a.m. or p.m.?', 'a.m.')).toBe(
      'Is it {{a.m.}} or p.m.?',
    );
    expect(markTermInExample('Is it am?', 'a.m.')).toBeNull();
  });

  it('devuelve null si la frase no contiene term', () => {
    expect(markTermInExample('Nothing here.', 'kettle')).toBeNull();
  });
});

describe('cleanText / cleanOptionalText', () => {
  it('recorta y colapsa espacios', () => {
    expect(cleanText('  follow \t  up ')).toBe('follow up');
  });

  it('vacío, en blanco o null es null', () => {
    expect(cleanOptionalText('   ')).toBeNull();
    expect(cleanOptionalText(null)).toBeNull();
    expect(cleanOptionalText(undefined)).toBeNull();
    expect(cleanOptionalText(' hola ')).toBe('hola');
  });
});

describe('applyMyWordInput', () => {
  const current: MyWordFields = {
    term: 'kettle',
    meaningEs: 'tetera',
    partOfSpeech: 'noun',
    cefrLevel: 'A2',
    exampleEn: 'Put the {{kettle}} on.',
    exampleEs: 'Pon la tetera.',
  };

  it('sin cambios devuelve lo mismo', () => {
    expect(applyMyWordInput(current, {})).toEqual(current);
  });

  it('cambia solo los campos enviados', () => {
    expect(
      applyMyWordInput(current, { meaningEs: 'hervidor', cefrLevel: 'B1' }),
    ).toEqual({ ...current, meaningEs: 'hervidor', cefrLevel: 'B1' });
  });

  it('marca el ejemplo nuevo', () => {
    expect(
      applyMyWordInput(current, { exampleEn: 'The kettle is hot.' }),
    ).toMatchObject({ exampleEn: 'The {{kettle}} is hot.' });
  });

  it('null o en blanco quita el ejemplo y su traducción', () => {
    expect(
      applyMyWordInput(current, { exampleEn: null, exampleEs: '  ' }),
    ).toMatchObject({ exampleEn: null, exampleEs: null });
  });

  it('al cambiar term vuelve a marcar el ejemplo guardado', () => {
    const withPot = { ...current, exampleEn: 'Put the {{kettle}} pot on.' };
    expect(applyMyWordInput(withPot, { term: 'pot' })).toMatchObject({
      term: 'pot',
      exampleEn: 'Put the kettle {{pot}} on.',
    });
  });

  it('devuelve null si el ejemplo no contiene term', () => {
    expect(applyMyWordInput(current, { term: 'teapot' })).toBeNull();
    expect(
      applyMyWordInput(current, { exampleEn: 'Nothing here.' }),
    ).toBeNull();
  });

  it('sin ejemplo cualquier term vale', () => {
    expect(
      applyMyWordInput({ ...current, exampleEn: null }, { term: 'teapot' }),
    ).toMatchObject({ term: 'teapot', exampleEn: null });
  });
});
