/**
 * Reordena una lista completa cuando solo se arrastró un subconjunto visible (por ejemplo, con un filtro):
 * los ítems visibles ocupan sus mismos lugares en el nuevo orden y el resto no se mueve.
 */
export function mergeOrder(allIds: string[], visibleNewOrder: string[]): string[] {
  const visible = new Set(visibleNewOrder);
  const queue = [...visibleNewOrder];
  return allIds.map((id) => (visible.has(id) ? queue.shift()! : id));
}
