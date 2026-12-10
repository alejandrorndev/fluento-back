/** Niveles del Marco Común Europeo (MCER), del más básico al más avanzado. */
export const CEFR_LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const;

export type CefrLevel = (typeof CEFR_LEVELS)[number];

/** Niveles que el usuario puede elegir: los que tienen contenido. */
export const SELECTABLE_CEFR_LEVELS = ['A1', 'A2', 'B1', 'B2'] as const;

export type SelectableCefrLevel = (typeof SELECTABLE_CEFR_LEVELS)[number];
