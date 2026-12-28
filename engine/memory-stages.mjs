/** Stable public names; callback names stay compatible with existing hosts. */
export const MEMORY_STAGES = Object.freeze([
  { id: 'incremental_extraction', name: '增量提取', task: 'extract', method: 'extractOnce', ledger: 'extraction' },
  { id: 'episodic_consolidation', name: '经历巩固', task: 'archive', method: 'archiveOnce', ledger: 'archive' },
  { id: 'knowledge_integration', name: '知识整合', task: 'integrate', method: 'integrateOnce', ledger: 'integration' },
  { id: 'self_profile_synthesis', name: '主体档案综合', task: 'self_profile', ledger: 'selfProfile' }
].map(Object.freeze));

export function memoryStage(id) {
  const stage = MEMORY_STAGES.find(row => row.id === id);
  if (!stage) throw new Error('UNKNOWN_MEMORY_STAGE');
  return stage;
}
