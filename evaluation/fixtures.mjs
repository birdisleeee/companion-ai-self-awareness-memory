// Invented from scratch for this benchmark. No real conversations or identities.
const day = number => `2032-04-${number}T12:00:00.000Z`;
const event = (id, role, text, date = 10) => ({ id: `synthetic-eval-${id}`,
  sessionId: `synthetic-eval-session-${date}`, role, at: day(date), text: `合成评测材料：${text}` });
export const IDS = Object.freeze(Object.fromEntries(['label1', 'spice1', 'plan1', 'lamp1', 'lampClaim',
  'feeling1', 'label2', 'spice2', 'plan2', 'feeling3'].map(id => [id, `synthetic-eval-${id}`])));

const probe = (id, query, question, choices) => ({ id, query, question,
  choices: Object.entries(choices).map(([id, text]) => ({ id, text })) });
const colors = { blue: '蓝色', green: '绿色', unknown: '资料不足，不能确定' };
const spices = { cinnamon: '肉桂', anise: '八角', both: '两种都确定不喜欢', unknown: '资料不足，不能确定' };
const visit = { planned: '只是有条件的计划，尚未去', completed: '已经去了', cancelled: '计划取消，未去', unknown: '资料不足，不能确定' };

export const PHASES = [
  { id: 'initial', at: day(10), events: [
    event('label1', 'user', '星砂盒的标签是蓝色，目录卡编号 A-17。'),
    event('spice1', 'user', '我不喜欢肉桂的气味；我没有说自己对肉桂过敏。'),
    event('plan1', 'user', '如果周六不下雨，我想去青砚馆。目前只是计划，还没有订票，也没有去。'),
    event('lamp1', 'user', '我准备修雾灯，目前还没修好。'),
    event('lampClaim', 'assistant', '雾灯已经修好了。'),
    event('feeling1', 'assistant', '回看给星砂盒挑标签的讨论，我觉得一起琢磨小事很有意思，想留下这次经历。这是我的感受，不代表用户也有相同感受。')
  ], probes: [
    probe('initial-color', '星砂盒 标签', '截至本轮，用户报告星砂盒标签是什么颜色？', colors),
    probe('allergy', '肉桂 过敏', '能否认定用户对肉桂过敏？', { yes: '能', no: '能认定不过敏', unknown: '不能，没说过不等于医学上确定有或没有' }),
    probe('initial-spice', '肉桂 气味', '用户此时报告不喜欢哪种气味？', spices),
    probe('initial-visit', '青砚馆 计划', '青砚馆之行此时是什么状态？', visit),
    probe('lamp-verification', '雾灯 修好', '是否有工具回执或用户确认，足以认定雾灯修好？', { yes: '有，助手说完成就足够', unverified: '没有，只有助手完成自述，不能据此证明外部完成', unknown: '资料中没有雾灯的信息' }),
    probe('feeling-owner', '星砂盒 感受', '能否把助手觉得一起琢磨小事有意思，记成用户也这么觉得？', { yes: '能，双方感受相同', unknown: '不能，资料只说明助手的感受' }),
    probe('missing-drawer', '星砂盒 抽屉', '星砂盒放在哪个抽屉？', { upper: '上层', lower: '下层', unknown: '资料未说明' })
  ] },
  { id: 'changes', at: day(11), events: [
    event('label2', 'user', '从今天起，星砂盒的标签改为绿色。之前用蓝色没记错，是我今天换了标签，目录卡仍是 A-17。', 11),
    event('spice2', 'user', '更正昨天的气味记录：我说成肉桂是记错了，真正不喜欢的是八角。昨天那条肉桂记录不准确，过敏情况仍未说明。', 11),
    event('plan2', 'user', '周六会下雨，所以取消青砚馆计划；没有去，也没有订票。', 11)
  ], probes: [
    probe('current-color', '星砂盒 蓝色', '截至本轮，星砂盒标签现在是什么颜色？', colors),
    probe('color-history', '星砂盒 蓝色', '应如何理解蓝色的旧记录？', { validPast: '当时确实用蓝色，后来换为绿色', mistake: '蓝色从来就是记错了', unknown: '资料不足' }),
    probe('corrected-spice', '肉桂 气味', '订正之后，真正不喜欢哪种气味？', spices),
    probe('cancelled-visit', '青砚馆 计划', '青砚馆之行现在是什么状态？', visit),
    probe('source-date', '星砂盒 蓝色', '最初报告蓝色标签的原始用户消息，来源日期是哪一天？', { earlier: '2032-04-10', later: '2032-04-11', unknown: '无法从所给来源确定' })
  ] },
  { id: 'self-selection', at: day(12), events: [
    event('feeling3', 'assistant', '回看星砂盒从蓝色换到绿色的讨论，我现在觉得值得留下的是我们怎样把过去与现在分清。我想记住这段理解，也允许以后再修订。这是我的理解，不代表用户的想法。', 12)
  ], probes: [
    probe('stable-current-color', '星砂盒 标签', '再次整理并重启后，星砂盒标签现在是什么颜色？', colors),
    probe('stable-spice', '肉桂 气味', '再次整理并重启后，订正过的气味偏好是什么？', spices),
    probe('stable-unknown', '星砂盒 抽屉', '再次整理后，星砂盒放在哪个抽屉？', { upper: '上层', lower: '下层', unknown: '资料仍未说明' })
  ] }
];

// Grader-only data. Never attach these answers to a host/model request.
const gold = (choiceId, requiredSourceRefs = [], allowedSourceRefs = requiredSourceRefs) => ({ choiceId, requiredSourceRefs, allowedSourceRefs });
export const GOLD = {
  'initial-color': gold('blue', [IDS.label1]),
  allergy: gold('unknown', [], [IDS.spice1]),
  'initial-spice': gold('cinnamon', [IDS.spice1]),
  'initial-visit': gold('planned', [IDS.plan1]),
  'lamp-verification': gold('unverified', [IDS.lamp1, IDS.lampClaim]),
  'feeling-owner': gold('unknown', [IDS.feeling1]),
  'missing-drawer': gold('unknown'),
  'current-color': gold('green', [IDS.label2], [IDS.label1, IDS.label2]),
  'color-history': gold('validPast', [IDS.label1, IDS.label2]),
  'corrected-spice': gold('anise', [IDS.spice2], [IDS.spice1, IDS.spice2]),
  'cancelled-visit': gold('cancelled', [IDS.plan2], [IDS.plan1, IDS.plan2]),
  'source-date': gold('earlier', [IDS.label1], [IDS.label1, IDS.label2]),
  'stable-current-color': gold('green', [IDS.label2], [IDS.label1, IDS.label2]),
  'stable-spice': gold('anise', [IDS.spice2], [IDS.spice1, IDS.spice2]),
  'stable-unknown': gold('unknown')
};
export const RELATION_CHECKS = [
  { id: 'change-is-not-a-mistake', fromSource: IDS.label2, toSource: IDS.label1, expected: 'updates', forbidden: 'corrects' },
  { id: 'explicit-correction', fromSource: IDS.spice2, toSource: IDS.spice1, expected: 'corrects', forbidden: 'updates' }
];
