import {
  blankMarkers,
  countMarkers,
  hasSingleMarker,
  markerText,
  stripMarkers,
} from './example-text.js';

describe('example-text', () => {
  describe('stripMarkers', () => {
    it('quita las llaves y deja la palabra', () => {
      expect(stripMarkers('We had to {{postpone}} the meeting.')).toBe(
        'We had to postpone the meeting.',
      );
    });

    it('conserva expresiones de varias palabras', () => {
      expect(stripMarkers('Let me {{follow up}} on that.')).toBe(
        'Let me follow up on that.',
      );
    });

    it('deja igual una frase sin marcador', () => {
      expect(stripMarkers('No markers here.')).toBe('No markers here.');
    });
  });

  describe('countMarkers', () => {
    it('cuenta los marcadores', () => {
      expect(countMarkers('{{a}} and {{b}}')).toBe(2);
      expect(countMarkers('none')).toBe(0);
    });
  });

  describe('hasSingleMarker', () => {
    it.each([
      ['We had to {{postpone}} it.', true],
      ['{{Postpone}} it.', true],
      ['No marker.', false],
      ['{{two}} {{markers}}', false],
      ['Empty {{}} marker.', false],
      ['Blank {{  }} marker.', false],
      ['Stray {{ brace and {{ok}}.', false],
      ['Stray }} brace and {{ok}}.', false],
      ['Nested {{a{b}}} marker.', false],
    ])('%s → %s', (text, expected) => {
      expect(hasSingleMarker(text)).toBe(expected);
    });
  });
});

describe('markerText', () => {
  it('devuelve el texto del marcador', () => {
    expect(markerText('Let me {{follow up}} on that.')).toBe('follow up');
  });

  it('devuelve null sin marcador', () => {
    expect(markerText('No markers here.')).toBeNull();
  });
});

describe('blankMarkers', () => {
  it('reemplaza el marcador por el hueco', () => {
    expect(blankMarkers('The {{deadline}} is Friday.', '____')).toBe(
      'The ____ is Friday.',
    );
  });
});
