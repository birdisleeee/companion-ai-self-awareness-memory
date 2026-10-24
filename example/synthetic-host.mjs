// Explicitly fictional data and deterministic decisions, with no external client.
export const T = '2030-01-02T12:00:00.000Z';
export const later = (at, hours) => new Date(Date.parse(at) + hours * 3600000).toISOString();
export const EVENTS = [
  { id: 'demo:user:1', sessionId: 'demo-session', role: 'user', at: later(T, -2), text: '虚构示例：我在比较纸模型的两种折法。' },
  { id: 'demo:assistant:1', sessionId: 'demo-session', role: 'assistant', at: later(T, -2), text: '虚构示例：我想继续弄清两种折法的差别，先保留这个问题。' }
];
export function reflectionDraft(context, patch = {}) {
  const source = context.evidence.find(item => item.kind === 'memory') ?? context.evidence[0];
  return {
    baseRevision: context.baseRevision, evidenceRevision: context.evidenceRevision,
    reason: '虚构示例：已有材料支持继续比较，也可以在复查后放下。',
    focuses: [{ id: 'paper_comparison', text: '虚构示例：我想理解纸模型两种折法的差别。',
      sourceRefs: [source.id], epistemicStatus: 'intention', status: 'active',
      nextStep: { kind: 'compare', note: '回读已有讨论，比较两种解释。' }, nextReviewAt: later(context.at, 1) }],
    selfUnderstanding: [], openQuestions: [], summary: '虚构示例：保留一个可修订的问题。',
    nextReviewAt: later(context.at, 1), ...patch
  };
}
export function syntheticHost({ onDeliver = () => {}, onReflect = () => {} } = {}) {
  return {
    target: { scopeId: 'companion', channel: 'synthetic', recipientId: 'fictional-recipient' },
    extract: ({ events }) => events.map(event => ({ category: 'knowledge', text: event.text,
      sourceRefs: [event.id], epistemicStatus: 'reported' })),
    archive: ({ events, candidates }) => {
      const user = events.find(event => event.role === 'user'), own = events.find(event => event.role === 'assistant');
      return [
        ...(user ? [{ id: 'demo-user-memory', category: 'knowledge', text: user.text,
          sourceRefs: [user.id], epistemicStatus: 'reported',
          candidateIds: candidates.filter(item => item.sourceRefs.includes(user.id)).map(item => item.id) }] : []),
        ...(own ? [{ id: 'demo-own-memory', category: 'reflection', text: own.text,
          sourceRefs: [own.id], epistemicStatus: 'subjective', candidateIds: [] }] : [])
      ];
    },
    reflect: context => { onReflect(context); return reflectionDraft(context); },
    compose: () => ({ send: true, reason: '虚构示例：一个有依据、可以明确表达的问题。', text: '虚构示例：我还想到了纸模型的一个比较角度。' }),
    deliver: request => { onDeliver(request); return { status: 'sent', deliveryId: 'synthetic-receipt', idempotencyKey: request.idempotencyKey }; },
    lookupDelivery: request => ({ status: 'sent', deliveryId: 'synthetic-receipt', idempotencyKey: request.idempotencyKey })
  };
}
