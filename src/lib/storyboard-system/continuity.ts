import type { StoryboardContent } from './schema';

export function storyboardContinuity(content: StoryboardContent) {
  const byId = new Map(content.shots.map((shot) => [shot.id, shot]));
  const parents = new Map<string, { id: string; choice: string }>();
  const visited = new Set<string>();
  const order: StoryboardContent['shots'] = [];

  for (const root of content.shots) {
    if (visited.has(root.id)) continue;
    visited.add(root.id);
    const queue = [root];
    for (let index = 0; index < queue.length; index += 1) {
      const shot = queue[index];
      order.push(shot);
      for (const branch of shot.branches) {
        const child = branch.targetShotId && byId.get(branch.targetShotId);
        if (!child || visited.has(child.id)) continue;
        visited.add(child.id);
        parents.set(child.id, { id: shot.id, choice: branch.choiceText });
        queue.push(child);
      }
    }
  }

  function context(id: string) {
    const beats: string[] = [];
    let referenceId: string | undefined;
    for (let edge = parents.get(id); edge; edge = parents.get(edge.id)) {
      const parent = byId.get(edge.id)!;
      if (!referenceId && (parent.backdrop || parent.artwork)) referenceId = parent.id;
      if (beats.length < 4) {
        beats.unshift([
          parent.scene,
          parent.speaker,
          parent.dialogue.slice(0, 200),
          edge.choice,
        ].filter(Boolean).join(' / '));
      }
    }
    return { beats, referenceId };
  }

  return {
    order,
    context,
    parentId: (id: string) => parents.get(id)?.id,
  };
}
