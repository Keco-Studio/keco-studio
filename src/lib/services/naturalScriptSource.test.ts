import { naturalScriptSource, naturalChoiceLabels } from './naturalScriptSource';

it('does not erase a title without a matching author profile block', () => {
  expect(naturalScriptSource('\u4eba\u7269\u8d44\u6599\n\u5411\u5bfc: \u6b22\u8fce。')).toBe('\u4eba\u7269\u8d44\u6599\n\u5411\u5bfc: \u6b22\u8fce。');
});

it('does not trim an unquoted standard speaker name ending in a reporting verb', () => {
  expect(naturalScriptSource('\u674e\u8bf4: \u4f60\u597d。')).toBe('\u674e\u8bf4: \u4f60\u597d。');
  expect(naturalScriptSource('\u674e\u8bf4：“\u4f60\u597d。”')).toBe('\u674e: \u4f60\u597d。');
});

it('normalizes cast declarations and bold branch markers without changing their words', () => {
  expect(naturalScriptSource([
    '人物：路人（林野）、学生（小雨）',
    '**分支一：主动搭话（可嵌套二级分支）**',
    '**嵌套分支A1：主动借伞 → 结局一（暖心同行）**',
  ].join('\n'))).toBe([
    '*人物：路人（林野）、学生（小雨）*',
    '分支一：主动搭话（可嵌套二级分支）',
    '嵌套分支A1：主动借伞 → 结局一（暖心同行）',
  ].join('\n'));
});

it('separates parenthetical performance cues from their dialogue', () => {
  expect(naturalScriptSource([
    '林野（静静观察片刻）：需要帮忙吗？',
    '小雨：（低声自语）该怎么回家啊？',
  ].join('\n'))).toBe([
    '*静静观察片刻*',
    '林野: 需要帮忙吗？',
    '*低声自语*',
    '小雨: 该怎么回家啊？',
  ].join('\n'));
});

it('recognizes explicit option declarations only when there are multiple labels', () => {
  expect(naturalChoiceLabels('\u8fd9\u91cc\u8ba9\u73a9\u5bb6\u9009\u62e9：\u8d70 / \u7b49。')).toEqual(['\u8d70', '\u7b49']);
  expect(naturalChoiceLabels('\u73a9\u5bb6\u9009\u62e9：\u6211\u60f3\u8d70。')).toEqual([]);
});
