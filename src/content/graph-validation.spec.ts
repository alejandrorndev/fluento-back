import {
  checkGraph,
  findGraphCycle,
  pathRange,
  reachableNodes,
  type Successors,
} from './graph-validation.js';

const graph =
  (edges: Record<string, string[]>): Successors =>
  (id) =>
    edges[id] ?? [];

describe('graph-validation', () => {
  //   a → b → d
  //   a → c → d, c → e
  const edges = { a: ['b', 'c'], b: ['d'], c: ['d', 'e'], d: [], e: [] };
  const ids = Object.keys(edges);

  it('findGraphCycle', () => {
    expect(findGraphCycle('a', ids, graph(edges))).toBeNull();
    // a → b → d → c → d: el ciclo se cierra en d.
    expect(findGraphCycle('a', ids, graph({ ...edges, d: ['c'] }))).toEqual([
      'd',
      'c',
      'd',
    ]);
    // También fuera de lo alcanzable desde start.
    expect(
      findGraphCycle(
        'a',
        [...ids, 'x', 'y'],
        graph({ ...edges, x: ['y'], y: ['x'] }),
      ),
    ).toEqual(['x', 'y', 'x']);
  });

  it('reachableNodes', () => {
    expect(reachableNodes('c', graph(edges))).toEqual(new Set(['c', 'd', 'e']));
  });

  it('pathRange suma el peso de los nodos de cada camino', () => {
    expect(pathRange('a', graph(edges), () => 1)).toEqual({ min: 3, max: 3 });
    expect(pathRange('a', graph(edges), (id) => (id === 'b' ? 5 : 1))).toEqual({
      min: 3,
      max: 7,
    });
    expect(pathRange('d', graph(edges), () => 0)).toEqual({ min: 0, max: 0 });
  });

  it('checkGraph reporta el ciclo (y corta) o los nodos inalcanzables', () => {
    const reports: [string, string, string | undefined][] = [];
    const report = (field: string, message: string, node?: string) =>
      reports.push([field, message, node]);

    expect(checkGraph('a', ids, graph({ ...edges, d: ['a'] }), report)).toBe(
      false,
    );
    expect(reports).toEqual([['next', 'hay un ciclo: a → b → d → a', 'a']]);

    reports.length = 0;
    expect(checkGraph('a', [...ids, 'z'], graph(edges), report)).toBe(true);
    expect(reports).toEqual([['(nodo)', 'no se alcanza desde start', 'z']]);
  });
});
