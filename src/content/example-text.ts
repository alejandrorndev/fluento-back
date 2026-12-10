/**
 * Marcador de la forma usada en una frase de ejemplo: `{{postpone}}`. El
 * contenido no puede tener llaves ni estar vacío.
 */
const MARKER = /\{\{([^{}]*)\}\}/g;

/** Cantidad de marcadores `{{…}}` bien formados de la frase. */
export function countMarkers(exampleEn: string): number {
  return exampleEn.match(MARKER)?.length ?? 0;
}

/**
 * `true` si la frase tiene exactamente un marcador `{{…}}`, con texto dentro,
 * y ninguna otra llave doble suelta.
 */
export function hasSingleMarker(exampleEn: string): boolean {
  const markers = [...exampleEn.matchAll(MARKER)];
  if (markers.length !== 1 || markers[0][1].trim() === '') {
    return false;
  }
  const rest = exampleEn.replace(MARKER, '');
  return !rest.includes('{{') && !rest.includes('}}');
}

/** Frase para mostrar: quita las llaves del marcador y deja la palabra. */
export function stripMarkers(exampleEn: string): string {
  return exampleEn.replace(MARKER, '$1');
}

/** Texto del primer marcador `{{…}}` sin recortar, o `null` si no hay. */
export function markerText(exampleEn: string): string | null {
  const match = /\{\{([^{}]*)\}\}/.exec(exampleEn);
  return match ? match[1] : null;
}

/** Reemplaza cada marcador `{{…}}` por `blank`. */
export function blankMarkers(exampleEn: string, blank: string): string {
  return exampleEn.replace(MARKER, blank);
}
