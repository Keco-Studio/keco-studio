import { buildStoryboardSourceSnapshot } from './sourceSnapshot';

describe('saved Script snapshots for Storyboard', () => {
  it('uses persisted flow rows and plot labels without converting the source document', () => {
    const snapshot = buildStoryboardSourceSnapshot({
      libraryId: '11111111-1111-4111-8111-111111111111',
      fingerprint: 'saved-flow-fingerprint',
      rows: [
        { id: 'a', values: { Label: 'A', Name: 'Narrator', Content: 'Knock', Option1: 'Open', Option1_Next: 'Jump B' } },
        { id: 'b', values: { Label: 'B', Name: 'Visitor', Content: 'Hello', Commands: 'End' } },
      ],
    });

    expect(snapshot.source).toEqual({
      libraryId: '11111111-1111-4111-8111-111111111111',
      dialogueVersion: 'saved-flow-fingerprint',
      flowVersion: 'saved-flow-fingerprint',
      fingerprint: 'saved-flow-fingerprint',
    });
    expect(snapshot.shots[0].scene).toBe('Opening');
    expect(snapshot.shots[0].branches).toEqual([
      { choiceText: 'Open', targetShotId: 'b' },
    ]);
  });
});
