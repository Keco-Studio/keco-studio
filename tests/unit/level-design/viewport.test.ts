import { sceneToScreenPoint, screenToScenePoint } from '@/features/level-design/model/viewport';

describe('Level Design viewport transforms', () => {
  it('round-trips screen and scene coordinates through pan and zoom', () => {
    const viewport = { zoom: 2, panX: 100, panY: 100 };
    const scene = screenToScenePoint({ x: 164, y: 132 }, viewport);

    expect(scene).toEqual({ x: 32, y: 16 });
    expect(sceneToScreenPoint(scene, viewport)).toEqual({ x: 164, y: 132 });
  });
});
