// All text and identities in this file were invented solely for an offline test.
export const AT = '2031-02-03T12:00:00.000Z';
export const FIRST_EVENTS = [
  { id: 'synthetic-label-user-1', sessionId: 'synthetic-label-session-1', role: 'user', at: AT,
    text: '合成演示：标本盒的标签是蓝色。' },
  { id: 'synthetic-label-assistant-1', sessionId: 'synthetic-label-session-1', role: 'assistant', at: AT,
    text: '合成演示：我想记下这次给标本盒选择标签的讨论，也想以后再比较我们的想法。' }
];
export const CORRECTION_EVENT = { id: 'synthetic-label-user-2', sessionId: 'synthetic-label-session-2', role: 'user',
  at: '2031-02-04T12:00:00.000Z', text: '合成演示：更正，标本盒标签是绿色，先前说蓝色是我记错了。' };
export const memoryId = event => `memory-${event.id}`;

/** Deterministic cognition double: exercises contracts, not semantic quality. */
export function syntheticMemoryTask({ task, data }) {
  if (task === 'extract') return data.events.map(event => ({ category: 'knowledge', text: event.text,
    sourceRefs: [event.id], epistemicStatus: event.role === 'user' ? 'reported' : 'subjective' }));
  if (task === 'archive') return data.events.map(event => ({ id: memoryId(event),
    category: event.role === 'user' ? 'knowledge' : 'experience',
    text: event.role === 'user' ? event.text : `## 发生了什么\n合成演示：讨论了标本盒标签。\n\n## 我的感受\n${event.text}\n\n## 我需要记住的\n合成演示：留下这次讨论，未来有材料再比较。`,
    sourceRefs: [event.id], epistemicStatus: event.role === 'user' ? 'reported' : 'subjective',
    candidateIds: data.candidates.filter(item => item.sourceRefs.includes(event.id)).map(item => item.id) }));
  if (task === 'integrate') {
    const newer = data.memories.find(item => item.sourceRefs.includes(CORRECTION_EVENT.id));
    const older = data.memories.find(item => item.sourceRefs.includes(FIRST_EVENTS[0].id));
    return { links: newer && older && data.newMemoryIds.includes(newer.id) ? [{ id: 'synthetic-label-correction',
      fromId: newer.id, toId: older.id, kind: 'corrects', note: '合成演示：用户明确订正了先前报告的标签颜色；保留旧原话及当时经历。',
      sourceRefs: [...new Set([...newer.sourceRefs, ...older.sourceRefs])] }] : [] };
  }
  throw new Error('UNKNOWN_SYNTHETIC_TASK');
}
