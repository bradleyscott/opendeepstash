export function mergeLessons(existing, additions) {
  const merged = new Map(existing.map((lesson) => [lesson.id, lesson]));
  for (const lesson of additions) merged.set(lesson.id, lesson);
  return [...merged.values()];
}
