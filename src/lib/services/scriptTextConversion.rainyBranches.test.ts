jest.mock('@/lib/agent/llm-client', () => ({ completeLlm: jest.fn() }));

import { completeLlm } from '@/lib/agent/llm-client';
import { resolveScriptTextForImport } from './scriptTextConversion';

const original = `Characters: commuter (Lin), student (Rain)
Scene: Evening, a sudden storm at a roadside bus shelter
The sky suddenly darkens. A drizzle turns into a downpour, and wind drives heavy drops against the bus shelter roof. Puddles spread across the quiet road as mist swallows the street. Rain huddles under the roof with a heavy schoolbag, gripping an umbrella with bent ribs and torn fabric. Repeated attempts to fix it fail. She frowns, paces, and stares helplessly into the rain. Lin, a commuter carrying a backpack, stops to take shelter and notices her distress.
O1: Start a conversation (jump O1)
O2: Watch silently (jump O2)
O1 branch [O1 | Start a conversation]
After watching quietly for a moment, he notices her difficulty and speaks gently.
Lin: I noticed you trying to fix your umbrella. Is it broken, leaving you unable to get home in this rain?
O1A: Offer an umbrella (jump O1A)
O1B: Offer reassurance (jump O1B)
O1A branch [O1A | Offer an umbrella → Ending one（A warm walk together）]
Lin: I have a large umbrella with room for both of us. This rain will not stop soon. If you do not mind, may I walk you home?
Laughs happily
Rain: Hello, hello! Ha ha ha!
Lin smiles and opens the large umbrella, tilting most of it toward Rain. They leave the shelter side by side, chatting softly as the warmth of their conversation makes the storm less daunting on the way home.
O1B branch [O1B | Offer reassurance → Ending two（A quiet kindness）]
Lin: There is no need to rush. Stay here in the shelter; the weather will improve.
Lin stops asking questions and waits quietly nearby. When the bus arrives, he waves goodbye and boards. Rain stays behind, her anxiety eased by a stranger's kindness as she waits for the storm to pass.
O2 branch [O2 | Watch silently → Ending three（Passing strangers）]
Lin notices Rain is upset but keeps his distance. He leans against the railing and watches the downpour while waiting for the bus.
Looking down at the broken umbrella, she brushes the bent ribs with her fingertips and murmurs to herself.
Rain: This is terrible. My family is waiting for me. How can I get home in this storm without an umbrella?
The two never speak, standing at opposite ends of the shelter. When his bus arrives, Lin gives a small nod and leaves. Rain is too worried to notice. They briefly share a corner of the storm before returning to their separate lives.`;

const edited = original
  .replace('O1: Start a conversation', 'Ah\nLin（Smiles）：11111\nRain（Laughs）：Hello\nO1: Start a conversation')
  .replace('[O1 | Start a conversation]', '[O1 | Branch one：Start a conversation（supports nested branches，leads to two different endings）]')
  .replace('[O1A | Offer an umbrella', '[O1A | Nested branch A1：Offer an umbrella')
  .replace('[O1B | Offer reassurance', '[O1B | Nested branch A2：Offer reassurance')
  .replace('[O2 | Watch silently', '[O2 | Branch two：Watch silently')
  .split('\n').map(line => /^(Lin smiles|Lin stops|Lin notices|The two never speak)/.test(line) ? `【${line}】` : line).join('\n');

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
        ['Start', 'O1', 'Start a conversation'],
        ['Start', 'O2', 'Watch silently'],
        ['O1', 'O1A', 'Offer an umbrella'],
        ['O1', 'O1B', 'Offer reassurance'],
      ]);
    },
  );
});
