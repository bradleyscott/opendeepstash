export const RETIRED_SOURCE_IDS = ['stats-nz', 'ourworldindata'];

export async function retireLessonsFromSources({
  catalogRepository,
  sourceIds,
  shardSize = 20,
  generatedAt = new Date().toISOString(),
}) {
  if (!catalogRepository || !Array.isArray(sourceIds) || sourceIds.length === 0) {
    return { removed: 0, index: null };
  }
  const retired = new Set(sourceIds);
  const lessons = await catalogRepository.readLessons();
  const kept = lessons.filter((lesson) => !retired.has(lesson.provenance?.sourceId));
  const removed = lessons.length - kept.length;
  if (!removed) return { removed: 0, index: null };
  const index = await catalogRepository.publish({ lessons: kept, shardSize, generatedAt });
  return { removed, index };
}
