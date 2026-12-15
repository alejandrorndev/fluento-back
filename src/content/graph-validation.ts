/**
 * Comprobaciones comunes de los grafos de contenido guionado (diálogos del
 * corte 10 e historias del corte 11). Son funciones puras sobre ids de nodos:
 * cada contenido dice cuáles son los sucesores de un nodo y cuánto pesa en un
 * camino.
 */

/** Nodos a los que lleva un nodo (sin repetir); vacío en un final. */
export type Successors = (id: string) => readonly string[];

/** Reporta un problema del grafo; `node` es el id del nodo, si aplica. */
export type GraphReport = (
  field: string,
  message: string,
  node?: string,
) => void;

/** Mínimo y máximo de un peso sumado por los caminos de `start` a un final. */
export interface PathRange {
  min: number;
  max: number;
}

/**
 * Un ciclo del grafo, como lista de nodos que vuelve al primero, o `null`.
 * Recorre desde `start` y luego desde los nodos de `ids` que no alcanzó.
 */
export function findGraphCycle(
  start: string,
  ids: readonly string[],
  next: Successors,
): string[] | null {
  const state = new Map<string, 'visiting' | 'done'>();
  const stack: string[] = [];

  const visit = (id: string): string[] | null => {
    state.set(id, 'visiting');
    stack.push(id);
    for (const successor of next(id)) {
      if (state.get(successor) === 'visiting') {
        return [...stack.slice(stack.indexOf(successor)), successor];
      }
      if (!state.has(successor)) {
        const cycle = visit(successor);
        if (cycle) return cycle;
      }
    }
    stack.pop();
    state.set(id, 'done');
    return null;
  };

  for (const id of [start, ...ids]) {
    if (!state.has(id)) {
      const cycle = visit(id);
      if (cycle) return cycle;
    }
  }
  return null;
}

/** Nodos alcanzables desde `start`, incluido él. */
export function reachableNodes(start: string, next: Successors): Set<string> {
  const seen = new Set([start]);
  const queue = [start];
  while (queue.length > 0) {
    for (const successor of next(queue.shift()!)) {
      if (!seen.has(successor)) {
        seen.add(successor);
        queue.push(successor);
      }
    }
  }
  return seen;
}

/**
 * Mínimo y máximo de la suma de `weight` en los caminos de `start` a un nodo
 * sin sucesores (incluidos ambos extremos). El grafo debe ser acíclico.
 */
export function pathRange(
  start: string,
  next: Successors,
  weight: (id: string) => number,
): PathRange {
  const memo = new Map<string, PathRange>();
  const range = (id: string): PathRange => {
    const known = memo.get(id);
    if (known) return known;
    const own = weight(id);
    const below = next(id).map(range);
    const result =
      below.length === 0
        ? { min: own, max: own }
        : {
            min: own + Math.min(...below.map((r) => r.min)),
            max: own + Math.max(...below.map((r) => r.max)),
          };
    memo.set(id, result);
    return result;
  };
  return range(start);
}

/**
 * Comprobaciones de forma comunes: sin ciclos (si hay uno, lo reporta en el
 * campo `next` y devuelve `false`, porque los recorridos de caminos no
 * terminarían) y todo nodo alcanzable desde `start`.
 */
export function checkGraph(
  start: string,
  ids: readonly string[],
  next: Successors,
  report: GraphReport,
): boolean {
  const cycle = findGraphCycle(start, ids, next);
  if (cycle) {
    report('next', `hay un ciclo: ${cycle.join(' → ')}`, cycle[0]);
    return false;
  }
  const reachable = reachableNodes(start, next);
  for (const id of ids) {
    if (!reachable.has(id)) {
      report('(nodo)', 'no se alcanza desde start', id);
    }
  }
  return true;
}
