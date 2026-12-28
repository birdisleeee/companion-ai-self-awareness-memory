/** Newly invented offline material; no real persona or interaction is reused. */
export const SELF_AT = '2032-04-05T10:00:00.000Z';
export const SELF_LATER = '2032-04-06T10:00:00.000Z';
export const OWN_NOTE = { id: 'synthetic-own-note-one', sessionId: 'synthetic-own-session-one', at: SELF_AT,
  kind: 'diary', reference: 'synthetic-diary-one',
  text: '合成演示：这次折纸试验中，我愿意先保留失败的小样再比较。它是这次明确的选择，尚不能说是我长期不变的习惯。' };
export const OWN_UPDATE = { id: 'synthetic-own-note-two', sessionId: 'synthetic-own-session-two', at: SELF_LATER,
  kind: 'activity', reference: 'synthetic-activity-two',
  text: '合成演示：经过新一轮折纸比较，我修订了先前的办法：只保留能说明差异的小样，仍保留第一次选择和当时的理由。' };

export function syntheticSelfTask({ task, data }) {
  if (task === 'extract') return data.events.filter(e => e.role === 'assistant').map(e => ({ category: 'reflection',
    text: e.text, sourceRefs: [e.id], epistemicStatus: 'subjective', selfKind: e.id === OWN_UPDATE.id ? 'change' : 'stance' }));
  if (task === 'archive') return data.events.filter(e => e.role === 'assistant').map(e => ({ id: `synthetic-self-${e.id}`,
    category: 'reflection', text: e.text, sourceRefs: [e.id], epistemicStatus: 'subjective',
    selfKind: e.id === OWN_UPDATE.id ? 'change' : 'stance',
    profile_review: true, candidateIds: data.candidates.filter(c => c.sourceRefs.includes(e.id)).map(c => c.id) }));
  if (task === 'integrate') {
    const newer = data.memories.find(m => m.sourceRefs.includes(OWN_UPDATE.id));
    const older = data.memories.find(m => m.sourceRefs.includes(OWN_NOTE.id));
    return { links: newer && older && data.newMemoryIds.includes(newer.id) ? [{ id: 'synthetic-self-update',
      fromId: newer.id, toId: older.id, kind: 'updates', note: '合成演示：后来调整做法，保留旧选择和理由。',
      sourceRefs: [OWN_NOTE.id, OWN_UPDATE.id] }] : [] };
  }
  if (task === 'self_profile') return { claims: [{ id: 'synthetic-self-lesson', kind: 'lesson', nature: 'inference',
    text: '合成认识：目前的记录体现了比较与修订自己的做法；不足以确定永久习惯。',
    memoryIds: data.memories.filter(m => m.self).map(m => m.id),
    sourceRefs: [...new Set(data.memories.filter(m => m.self).flatMap(m => m.sourceRefs))] }] };
  throw new Error('UNKNOWN_SYNTHETIC_TASK');
}
