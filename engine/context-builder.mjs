const lists = ['focuses', 'selfUnderstanding', 'openQuestions'];
const check = (condition, code) => { if (!condition) throw new Error(code); };
const live = item => ['active', 'waiting'].includes(item.status);
function refsOf(item) {
  check(item && Array.isArray(item.sourceRefs) && item.sourceRefs.every(id => typeof id === 'string' && id.length > 0), 'INVALID_CONTEXT_SOURCE_REFS');
  return item.sourceRefs;
}

/**
 * Build a bounded reflection working set, preserving every active MIND source and
 * its transitive lineage. Character limits count evidence text (JS string length),
 * not the stable profile/rules or JSON envelope; hosts budget those separately.
 * Canonical evidence remains in the store. This function only prepares a view.
 */
export function buildReflectionContext(context, { maxEvidenceItems = 128, maxEvidenceChars = 64000, requiredSourceRefs = [] } = {}) {
  check(Number.isSafeInteger(maxEvidenceItems) && maxEvidenceItems > 0 &&
    Number.isSafeInteger(maxEvidenceChars) && maxEvidenceChars > 0, 'INVALID_CONTEXT_BUDGET');
  check(context && Array.isArray(context.evidence) && context.currentMind && typeof context.currentMind === 'object', 'INVALID_REFLECTION_CONTEXT');
  const evidence = context.evidence.filter(item => item.active !== false), byId = new Map();
  for (const item of evidence) {
    check(item && typeof item.id === 'string' && item.id.length > 0 && typeof item.text === 'string' &&
      ['event', 'memory'].includes(item.kind) && !byId.has(item.id), 'INVALID_CONTEXT_EVIDENCE');
    refsOf(item); byId.set(item.id, item);
  }
  const selected = new Set(); let chars = 0;
  function lineage(id) {
    const result = new Set(), visiting = new Set();
    // Iterative DFS keeps long but valid source chains from exhausting the JS call stack.
    const stack = [{ id, exit: false }];
    while (stack.length) {
      const entry = stack.pop();
      if (entry.exit) { visiting.delete(entry.id); result.add(entry.id); continue; }
      if (result.has(entry.id)) continue;
      check(!visiting.has(entry.id), 'CONTEXT_LINEAGE_CYCLE');
      const item = byId.get(entry.id); check(item, 'CONTEXT_SOURCE_MISSING');
      visiting.add(entry.id); stack.push({ id: entry.id, exit: true });
      for (const ref of [...refsOf(item)].reverse()) stack.push({ id: ref, exit: false });
    }
    return result;
  }
  function include(ids, mandatory) {
    const additions = [...ids].filter(id => !selected.has(id));
    const nextChars = chars + additions.reduce((sum, id) => sum + byId.get(id).text.length, 0);
    if (selected.size + additions.length > maxEvidenceItems || nextChars > maxEvidenceChars) {
      check(!mandatory, 'CONTEXT_BUDGET_EXCEEDED'); return false;
    }
    for (const id of additions) selected.add(id);
    chars = nextChars; return true;
  }
  check(Array.isArray(requiredSourceRefs) && requiredSourceRefs.every(id => typeof id === 'string'), 'INVALID_CONTEXT_SOURCE_REFS');
  const mandatory = new Set();
  for (const ref of requiredSourceRefs) for (const id of lineage(ref)) mandatory.add(id);
  for (const name of lists) {
    const items = context.currentMind[name] ?? [];
    check(Array.isArray(items), 'INVALID_REFLECTION_CONTEXT');
    for (const item of items.filter(live)) for (const ref of refsOf(item)) {
      for (const id of lineage(ref)) mandatory.add(id);
    }
  }
  include(mandatory, true);
  const ranked = evidence.map((item, index) => ({ item, index, time: Number.isFinite(Date.parse(item.at)) ? Date.parse(item.at) : 0 }))
    .sort((a, b) => (a.item.kind === 'memory' ? 0 : 1) - (b.item.kind === 'memory' ? 0 : 1) ||
      b.time - a.time || b.index - a.index);
  for (const { item } of ranked) if (!selected.has(item.id)) include(lineage(item.id), false);
  const result = structuredClone(context);
  // Preserve canonical order for readability; ranking only decides membership.
  result.evidence = structuredClone(evidence.filter(item => selected.has(item.id)));
  if (Object.hasOwn(context, 'closedThreads')) {
    check(Array.isArray(context.closedThreads), 'INVALID_REFLECTION_CONTEXT');
    result.closedThreads = structuredClone(context.closedThreads.filter(item => refsOf(item).every(id => selected.has(id))));
  }
  if (Object.hasOwn(context, 'evidenceSources')) {
    check(Array.isArray(context.evidenceSources), 'INVALID_REFLECTION_CONTEXT');
    result.evidenceSources = structuredClone(context.evidenceSources.filter(item => selected.has(item.id)));
  }
  return { context: result, allowedSourceIds: result.evidence.map(item => item.id) };
}

/** Reject a reflection citing canonical evidence the reflection was never given. */
export function validateReflectionSources(draft, allowedSourceIds) {
  check(Array.isArray(allowedSourceIds) || allowedSourceIds instanceof Set, 'INVALID_SOURCE_ALLOWLIST');
  const allowed = new Set(allowedSourceIds);
  check([...allowed].every(id => typeof id === 'string' && id.length > 0), 'INVALID_SOURCE_ALLOWLIST');
  check(draft && typeof draft === 'object', 'INVALID_REFLECTION_DRAFT');
  for (const name of lists) {
    check(Array.isArray(draft[name]), 'INVALID_REFLECTION_DRAFT');
    for (const item of draft[name]) {
      check(item && Array.isArray(item.sourceRefs) && item.sourceRefs.length > 0, 'INVALID_REFLECTION_DRAFT');
      check(item.sourceRefs.every(id => allowed.has(id)), 'REFLECTION_SOURCE_NOT_DELIVERED');
    }
  }
  return true;
}
