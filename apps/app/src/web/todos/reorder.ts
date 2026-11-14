/** The list with one to-do moved before another, or to the end, as the server will order it. */
export const reorder = <T extends { id: string }>(
  todos: readonly T[],
  id: string,
  beforeId: string | null,
) => {
  const moving = todos.find((todo) => todo.id === id);

  if (!moving) return [...todos];

  const rest = todos.filter((todo) => todo.id !== id);
  const at = beforeId ? rest.findIndex((todo) => todo.id === beforeId) : -1;

  return at < 0 ? [...rest, moving] : rest.toSpliced(at, 0, moving);
};
