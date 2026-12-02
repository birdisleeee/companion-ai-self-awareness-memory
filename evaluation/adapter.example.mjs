// Copy OUTSIDE the repository. Use the existing Agent's structured task runner.
// This file imports no provider, credentials, model cache or private profile.
export function evaluationAdapter(runStructuredTask, label) {
  if (typeof runStructuredTask !== 'function' || typeof label !== 'string' || !label.trim()) throw new Error('EXISTING_TASK_RUNNER_REQUIRED');
  return { kind: 'model', label, runTask: (request, { signal }) => runStructuredTask(request, { signal }) };
}

// Your external module must export a configured adapter as default, for example:
// export default evaluationAdapter(yourExistingAgent.runStructuredTask.bind(yourExistingAgent), 'your model and settings');
// extract/archive return arrays; integrate returns {links:[]}; answer returns
// {answers:[{id,choiceId,sourceRefs,rationale}]}. Preserve roles and source text.
// Do not send GOLD, a desired score, or this repository's test double to a model.
