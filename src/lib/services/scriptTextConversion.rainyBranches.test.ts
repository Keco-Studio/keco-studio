jest.mock('@/lib/agent/llm-client', () => ({ completeLlm: jest.fn() }));

import { completeLlm } from '@/lib/agent/llm-client';
import { resolveScriptTextForImport } from './scriptTextConversion';

const original = `人物：路人（林野）、学生（小雨）
场景：傍晚，暴雨突袭的街边公交亭
天色骤然暗沉。原本淅淅沥沥的小雨骤然变势，狂风裹挟着豆大的雨点疯狂砸落，噼里啪啦拍打着街边的公交亭顶棚。路面迅速积起大片水洼，车流稀少，整条街道被茫茫雨雾笼罩。学生小雨背着厚重的书包，狼狈躲在亭下，双手紧紧攥着一把伞骨弯折、伞面破损的雨伞。她反复拉扯、尝试修复，却毫无用处，眉头紧紧拧起，脚步不停来回踱步，眼神焦灼地望向无边雨幕，满心手足无措。路人林野背着双肩包，刚结束通勤，驻足公交亭避雨，目光无意间留意到情绪低落的小雨
O1: 主动搭话 (jump O1)
O2: 沉默旁观 (jump O2)
O1 branch [O1 | 主动搭话]
静静观察片刻，看出她的窘迫，语气温和轻柔。
林野: 同学，看你一直在摆弄雨伞，是伞坏掉了，没办法冒雨赶路吗？
O1A: 主动借伞 (jump O1A)
O1B: 温柔宽慰 (jump O1B)
O1A branch [O1A | 主动借伞 → 结局一（暖心同行）]
林野: 我随身带了一把大号双人伞，防雨效果很好，完全够我们两个人用。我看这雨一时半会儿停不了，不介意的话，我顺路送你回家吧？
开心地笑
小雨: 你好你好 哈哈哈哈哈
林野笑着撑开大伞，将大半伞面偏向小雨，两人并肩走出公交亭。雨声淅沥，伞下暖意融融，两人一路轻声闲聊，消解了陌生的隔阂，在暴雨中安稳前行，温柔奔赴各自的归途
O1B branch [O1B | 温柔宽慰 → 结局二（善意留白）]
林野: 那先别急，安心在亭里躲雨，天气总会好转的。
林野不再过多打扰，安静陪在一旁等候。片刻后公交到站，林野挥手道别乘车离开。小雨留在亭中，心里的焦虑被陌生的善意抚平，静静等待雨势变小，独自静待天晴，留存一份温暖的陌生人善意
O2 branch [O2 | 沉默旁观 → 结局三（擦肩陌路）]
林野看出小雨心绪不佳，恪守分寸，没有出声打扰，安静靠在亭边的栏杆上，目光望向滂沱大雨，默默等候公交
低头盯着手中破损的雨伞，指尖轻轻摩挲弯折的伞骨，小声喃喃自语
小雨: 这下真的糟了，家里还等着我回去，这么大的雨，又没有伞，到底该怎么回家啊……
两人全程无交流，各自伫立在公交亭两端。不久后直达林野住处的公交驶来，林野简单抬眸示意，随即上车离去。小雨始终沉浸在自己的焦虑中，未曾留意。茫茫雨幕里，两人短暂同处一隅，最终擦肩而过，全程无交集，归于各自的人生轨迹`;

const edited = original
  .replace('O1: 主动搭话', '啊啊\n林野（Smiles）：11111\n小雨（笑了）：你好\nO1: 主动搭话')
  .replace('[O1 | 主动搭话]', '[O1 | 分支一：主动搭话（可嵌套二级分支，衍生两个不同结局）]')
  .replace('[O1A | 主动借伞', '[O1A | 嵌套分支A1：主动借伞')
  .replace('[O1B | 温柔宽慰', '[O1B | 嵌套分支A2：温柔宽慰')
  .replace('[O2 | 沉默旁观', '[O2 | 分支二：沉默旁观')
  .split('\n').map(line => /^(林野笑着|林野不再|林野看出|两人全程)/.test(line) ? `【${line}】` : line).join('\n');

describe('rainy bus-stop branch topology', () => {
  it.each([['original', original], ['edited', edited]])(
    'keeps the %s user script as five plots, four choices, and three independent endings without AI',
    async (_version, source) => {
      jest.mocked(completeLlm).mockClear();
      const result = await resolveScriptTextForImport(source, { enableAiPlotPlanning: false });
      expect(result.fallback).toBe(false);
      expect(result.attempts).toBe(0);
      expect(completeLlm).not.toHaveBeenCalled();
      expect(result.plotPlan.nodes.map(node => node.id)).toEqual(['Start', 'O1', 'O1A', 'O1B', 'O2']);
      expect(result.plotPlan.edges.map(edge => [edge.fromPlotNodeId, edge.toPlotNodeId, edge.optionText])).toEqual([
        ['Start', 'O1', '主动搭话'],
        ['Start', 'O2', '沉默旁观'],
        ['O1', 'O1A', '主动借伞'],
        ['O1', 'O1B', '温柔宽慰'],
      ]);
    },
  );
});
