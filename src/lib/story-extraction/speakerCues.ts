import type { StoryDocument, StoryNode } from '@/lib/story-ir/schema';
import type { SegmentedStorySource } from '@/lib/story-plan/sourceSegments';

export function separateInlineSpeakerCues(
  document: StoryDocument,
  source: SegmentedStorySource,
): StoryDocument {
  const labels = new Set(document.nodes.map((node) => node.label));
  return {
    ...document,
    nodes: document.nodes.flatMap((node): StoryNode[] => {
      if (node.type !== 'dialogue' || !node.speaker) return [node];
      const unitIds = new Set(node.sourceRefs
        .filter((reference) => reference.sourceId === source.sourceId)
        .map((reference) => reference.unitId));
      const candidates = [...unitIds].flatMap((unitId) => {
        const segments = source.segments.filter((segment) => segment.unitId === unitId);
        const cues = segments.filter((segment) => segment.kind === 'stage_direction');
        const speech = segments.filter((segment) => segment.kind === 'dialogue');
        if (cues.length !== 1 || speech.length !== 1
          || !segments.some((segment) => segment.kind === 'speaker')) return [];
        return node.content.trim() === `${cues[0].text}\n${speech[0].text}`
          ? [{ cue: cues[0].text, dialogue: speech[0].text }]
          : [];
      });
      if (candidates.length !== 1) return [node];
      let suffix = '_speech';
      let index = 1;
      let speechLabel = `${node.label.slice(0, 64 - suffix.length)}${suffix}`;
      while (labels.has(speechLabel)) {
        suffix = `_speech_${++index}`;
        speechLabel = `${node.label.slice(0, 64 - suffix.length)}${suffix}`;
      }
      labels.add(speechLabel);
      return [{
        ...node,
        type: 'narration',
        presentationType: 3,
        content: candidates[0].cue,
        commands: [],
        options: [],
        next: speechLabel,
      }, {
        ...node,
        label: speechLabel,
        content: candidates[0].dialogue,
      }];
    }),
  };
}
