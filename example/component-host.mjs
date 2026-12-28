import { syntheticMemoryTask } from './memory-host.mjs';

/** Deterministic synthetic cognition only; not model behavior or persona data. */
export function syntheticComponentTask(request) {
  if (request.task === 'archive') return syntheticMemoryTask(request).map(m =>
    m.category === 'experience' ? { ...m, profile_review: true } : m);
  if (request.task !== 'self_profile') return syntheticMemoryTask(request);
  const memories = request.data.memories;
  return { claims: [{ id: 'synthetic-learning', kind: 'lesson', nature: 'inference',
    text: `合成认识：这份档案针对本次实际交付的记录；最近材料为：${memories.at(-1).text}`,
    memoryIds: memories.map(m => m.id), sourceRefs: [...new Set(memories.flatMap(m => m.sourceRefs))] }] };
}
