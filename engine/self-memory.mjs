import fs from 'node:fs';
import path from 'node:path';
import { atomicWrite, check, identifier } from './memory-store.mjs';
import { withFileLock } from './file-lock.mjs';
import { privateDirectory, ordinaryFile } from './private-paths.mjs';

const HEADER = '<!-- generated self-memory; canonical: memory-state.json -->\n';
/** Authored self records are ordinary committed memories, not profile claims. */
export function selfMemoryView(state, ownerRef, limit = 12) {
  check(identifier(ownerRef) && Number.isInteger(limit) && limit > 0 && limit <= 100, 'INVALID_SELF_VIEW');
  const activeSources = new Map(state.events.filter(e => e.active && e.scope === state.scope).map(e => [e.id, e]));
  const all = state.memories.filter(m => m.active && m.scope === state.scope && m.self?.subjectRef === ownerRef && m.self.authorRef === ownerRef &&
    m.sourceRefs.every(id => activeSources.has(id)) && m.sourceRefs.some(id => activeSources.get(id)?.speakerRef === ownerRef && activeSources.get(id)?.role === 'assistant'));
  const records = all.slice(-limit).map(m => structuredClone(m));
  const ids = new Set(records.map(m => m.id)), refs = new Set(records.flatMap(m => m.sourceRefs));
  const relations = (state.integration?.links ?? []).filter(l => ids.has(l.fromId) && ids.has(l.toId) && l.sourceRefs.every(id => state.events.some(e => e.id === id && e.active)));
  for (const link of relations) for (const id of link.sourceRefs) refs.add(id);
  return { ownerRef, scope: state.scope, sourceRevision: state.revision,
    coverage: all.length > limit ? 'latest_records' : 'all_active_records', totalRecords: all.length,
    records, sources: structuredClone(state.events.filter(e => e.active && refs.has(e.id))), relations: structuredClone(relations) };
}

/** Rebuildable projection only; existing handwritten files are never replaced. */
export function rebuildSelfMemory(store, directory, ownerRef) {
  privateDirectory(directory);
  return withFileLock(store.lock, () => {
    const filename = path.join(directory, 'memories.md'); ordinaryFile(filename);
    if (fs.existsSync(filename)) check(fs.readFileSync(filename, 'utf8').startsWith(HEADER), 'SELF_MEMORY_VIEW_CONFLICT');
    const view = selfMemoryView(store.load(), ownerRef, 100);
    const rows = view.records.map(m => `## ${m.id}\n\n${m.text}\n\n- 类型：${m.self.kind}\n- 主体／表达作者：${ownerRef}\n- 记录时间：${m.createdAt}\n- 性质：${m.epistemicStatus}\n- 原始依据：${m.sourceRefs.join(', ')}\n`).join('\n');
    const content = `${HEADER}# Authored self memories\n\n主体：${ownerRef}\n规范版本：${view.sourceRevision}\n展示范围：${view.coverage}\n有效记录：${view.totalRecords}\n\n${rows}\n\n## 关联与修订\n\n${view.relations.map(l => `- ${l.fromId} ${l.kind} ${l.toId}: ${l.note}`).join('\n')}\n`;
    if (!fs.existsSync(filename) || fs.readFileSync(filename, 'utf8') !== content) atomicWrite(filename, content);
    return view;
  });
}
