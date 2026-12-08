/**
 * Catalogue invariants for `src/shared/aiModels.ts`.
 *
 * Run with `npm run check:models`. These assertions exist to protect the cost
 * policy: the cheap model must stay the default, and no premium entry may become
 * reachable without an explicit user choice.
 */
import {
  AI_MODELS,
  DEFAULT_AI_MODEL,
  EFFORT_ORDER,
  PREMIUM_MODEL_IDS,
  isSelectableModel,
  resolveSelection,
} from '../src/shared/aiModels';

const failures: string[] = [];

const expect = (condition: boolean, message: string): void => {
  if (!condition) failures.push(message);
};

// --- default model policy -------------------------------------------------
expect(
  AI_MODELS.some((model) => model.id === DEFAULT_AI_MODEL),
  `DEFAULT_AI_MODEL "${DEFAULT_AI_MODEL}" is not in the catalogue`
);
expect(
  !PREMIUM_MODEL_IDS.has(DEFAULT_AI_MODEL),
  `DEFAULT_AI_MODEL "${DEFAULT_AI_MODEL}" must not be a premium (opt-in) model`
);
expect(
  AI_MODELS[0]?.id === DEFAULT_AI_MODEL && !AI_MODELS[0]?.premium,
  `the first catalogue entry must be the non-premium default "${DEFAULT_AI_MODEL}"`
);

// --- structural invariants ------------------------------------------------
const ids = AI_MODELS.map((model) => model.id);
expect(new Set(ids).size === ids.length, `duplicate model ids: ${ids.join(', ')}`);
expect(
  ids.join(',') === 'gpt-6-luna,gpt-6.1-terra',
  `only GPT-6 Luna and GPT-6.1 Terra should be selectable; found: ${ids.join(', ')}`
);

for (const model of AI_MODELS) {
  if (model.reasoning) {
    expect(model.efforts.length > 0, `${model.id} is reasoning but declares no efforts`);
  } else {
    expect(model.efforts.length === 0, `${model.id} is not reasoning but declares efforts`);
  }
  for (const effort of model.efforts) {
    expect(
      (EFFORT_ORDER as readonly string[]).includes(effort),
      `${model.id} declares unknown effort "${effort}"`
    );
  }
  if (model.pinnedEffort) {
    expect(
      model.efforts.includes(model.pinnedEffort),
      `${model.id} pins effort "${model.pinnedEffort}" which it does not declare`
    );
  }
  expect(
    model.pinnedEffort === undefined || model.reasoning,
    `${model.id} pins an effort but is not a reasoning model`
  );
}

// --- resolution behaviour -------------------------------------------------
const luna = resolveSelection('gpt-6-luna', 'max');
expect(luna.apiModel === 'gpt-6-luna', 'gpt-6-luna must resolve to the gpt-6-luna API model');
expect(luna.effort === 'max', 'gpt-6-luna must accept the max reasoning effort');
expect(
  resolveSelection('gpt-6-luna', 'none').effort === 'none',
  'gpt-6-luna must accept the none reasoning effort'
);
expect(!PREMIUM_MODEL_IDS.has('gpt-6-luna'), 'gpt-6-luna must be the non-premium default');

const terra = resolveSelection('gpt-6.1-terra', 'high');
expect(terra.apiModel === 'gpt-6.1-terra', 'gpt-6.1-terra must resolve to the gpt-6.1-terra API model');
expect(terra.effort === 'high', 'gpt-6.1-terra must accept high');
expect(
  terra.spec.efforts.join(',') === 'none,low,medium,high,xhigh,max',
  'gpt-6.1-terra must declare the documented reasoning effort values'
);
expect(terra.spec.inputPricePerMTok === 1,
  'gpt-6.1-terra must use the documented input price'
);
expect(terra.spec.outputPricePerMTok === 5,
  'gpt-6.1-terra must use the documented output price'
);
expect(PREMIUM_MODEL_IDS.has('gpt-6.1-terra'), 'gpt-6.1-terra must remain opt-in (premium)');

for (const removedId of [
  'gpt-4o-mini',
  'gpt-4.1-mini',
  'gpt-4o',
  'gpt-5-mini',
  'gpt-5-mini-high',
  'gpt-5.6-luna',
  'gpt-5.4-mini',
]) {
  expect(!isSelectableModel(removedId), `${removedId} must no longer be selectable`);
  expect(
    resolveSelection(removedId).spec.id === DEFAULT_AI_MODEL,
    `${removedId} must fall back to the GPT-6 Luna default`
  );
}

const unknown = resolveSelection('not-a-model', 'high');
expect(
  unknown.spec.id === DEFAULT_AI_MODEL,
  'an unknown model id must fall back to the cheap default, not to a premium model'
);

// --- report --------------------------------------------------------------
if (failures.length > 0) {
  console.error(`AI model catalogue check FAILED (${failures.length}):`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log(`AI model catalogue OK — ${AI_MODELS.length} entries, default ${DEFAULT_AI_MODEL}.`);
