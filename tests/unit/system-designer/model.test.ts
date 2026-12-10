import {
  applyBaseSystem,
  createSystem,
  createTemplate,
  deleteSystem,
  filterSystems,
  finalizeSystem,
  importTemplate,
  selectInboundReferences,
  updateSystem,
  validateSystemName,
  type SystemDesignerState,
  type SystemDraft,
  type SystemRecord,
} from '@/features/system-designer/model';

const rules = {
  triggers: 'When combat starts.',
  effects: 'Resolve attacks and damage.',
  parameters: 'Turn limit: 20.',
  boundaries: 'A draw is allowed.',
};

function system(overrides: Partial<SystemRecord>): SystemRecord {
  return {
    id: 'combat',
    name: 'Combat System',
    category: 'Core Gameplay',
    applicableScope: 'Tactical encounters',
    description: 'Owns attack, damage, and victory rules.',
    rules,
    status: 'final',
    baseSystemId: null,
    dependencies: [],
    projectIds: ['project-aurora'],
    sourceTemplateId: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    changes: [],
    ...overrides,
  };
}

function state(systems: SystemRecord[]): SystemDesignerState {
  return { systems, templates: [], selectedSystemId: systems[0]?.id ?? null };
}

describe('System Designer domain model', () => {
  it('filters project systems by name, type text, and category', () => {
    const systems = [
      system({ id: 'combat', name: 'Combat System', category: 'Core Gameplay' }),
      system({ id: 'currency', name: 'Currency System', category: 'Resource Economy' }),
    ];

    expect(filterSystems(systems, 'economy', 'All').map((item) => item.id)).toEqual(['currency']);
    expect(filterSystems(systems, '', 'Core Gameplay').map((item) => item.id)).toEqual(['combat']);
    expect(filterSystems(systems, 'currency', 'Core Gameplay')).toEqual([]);
  });

  it('derives inbound references instead of storing duplicate counts', () => {
    const combat = system({ id: 'combat' });
    const quest = system({
      id: 'quest',
      name: 'Quest System',
      dependencies: [{ systemId: 'combat', purpose: 'Read encounter outcomes.' }],
    });

    expect(selectInboundReferences(state([combat, quest]), 'combat').map((item) => item.name)).toEqual([
      'Quest System',
    ]);
  });

  it('inherits rules and dependencies from a finalized base without replacing identity fields', () => {
    const base = system({
      id: 'combat',
      dependencies: [{ systemId: 'attributes', purpose: 'Read combat stats.' }],
    });
    const draft: SystemDraft = {
      name: 'Boss Combat',
      category: 'Core Gameplay',
      applicableScope: 'Boss encounters',
      description: 'A variant for multi-phase bosses.',
      rules: { triggers: '', effects: '', parameters: '', boundaries: '' },
      baseSystemId: null,
      dependencies: [],
    };

    expect(applyBaseSystem(draft, base)).toEqual({
      ...draft,
      name: 'Boss Combat',
      applicableScope: 'Boss encounters',
      description: 'A variant for multi-phase bosses.',
      rules,
      baseSystemId: 'combat',
      dependencies: [{ systemId: 'attributes', purpose: 'Read combat stats.' }],
    });
    expect(() => applyBaseSystem(draft, system({ status: 'draft' }))).toThrow(
      'Only finalized systems can be used as a base.',
    );
  });

  it('creates a draft and rejects duplicate names case-insensitively', () => {
    const initial = state([system({ id: 'combat' })]);
    const draft: SystemDraft = {
      name: 'Quest System',
      category: 'Content & Narrative',
      applicableScope: 'Campaign progression',
      description: 'Tracks objectives and rewards.',
      rules,
      baseSystemId: null,
      dependencies: [{ systemId: 'combat', purpose: 'Complete combat objectives.' }],
    };

    const next = createSystem(initial, draft, {
      id: 'quest',
      now: '2026-12-10T00:00:00.000Z',
    });

    expect(next.systems[1]).toMatchObject({ id: 'quest', name: 'Quest System', status: 'draft' });
    expect(next.selectedSystemId).toBe('quest');
    expect(validateSystemName(next.systems, ' combat system ')).toBe('A system with this name already exists.');
    expect(validateSystemName(next.systems, 'Combat System', 'combat')).toBeNull();
  });

  it('deletes a system and prunes its base and dependency links', () => {
    const initial = state([
      system({ id: 'combat' }),
      system({
        id: 'boss',
        name: 'Boss Combat',
        baseSystemId: 'combat',
        dependencies: [{ systemId: 'combat', purpose: 'Reuse combat resolution.' }],
      }),
    ]);

    const next = deleteSystem(initial, 'combat');

    expect(next.systems).toHaveLength(1);
    expect(next.systems[0]).toMatchObject({ id: 'boss', baseSystemId: null, dependencies: [] });
    expect(next.selectedSystemId).toBe('boss');
  });

  it('snapshots a finalized system as a template and imports it as a new draft', () => {
    const combat = system({
      dependencies: [{ systemId: 'attributes', purpose: 'Read combat stats.' }],
    });
    const attributes = system({ id: 'attributes', name: 'Attributes & Level', category: 'Numeric Growth' });
    const templated = createTemplate(
      state([combat, attributes]),
      'combat',
      { name: 'Tactical Combat Kit', description: 'Reusable turn-based combat.', category: 'Foundation' },
      { id: 'template-combat', now: '2026-12-10T01:00:00.000Z' },
    );

    expect(templated.templates[0]).toMatchObject({
      id: 'template-combat',
      name: 'Tactical Combat Kit',
      category: 'Foundation',
      source: 'mine',
    });
    expect(templated.templates[0].dependencyBlueprints).toEqual([
      { targetName: 'Attributes & Level', purpose: 'Read combat stats.' },
    ]);

    const imported = importTemplate(templated, 'template-combat', {
      id: 'combat-copy',
      now: '2026-12-10T02:00:00.000Z',
      name: 'Combat System Copy',
    });
    expect(imported.systems.at(-1)).toMatchObject({
      id: 'combat-copy',
      name: 'Combat System Copy',
      status: 'draft',
      sourceTemplateId: 'template-combat',
      dependencies: [{ systemId: 'attributes', purpose: 'Read combat stats.' }],
    });
  });

  it('updates drafts without history and records changes to finalized systems', () => {
    const draftState = state([system({ id: 'currency', name: 'Currency System', status: 'draft' })]);
    const editedDraft = updateSystem(
      draftState,
      'currency',
      { ...draftState.systems[0], description: 'Owns every wallet and transaction.' },
      '2026-12-10T03:00:00.000Z',
    );
    expect(editedDraft.systems[0].description).toBe('Owns every wallet and transaction.');
    expect(editedDraft.systems[0].changes).toEqual([]);

    const finalState = state([system({ id: 'combat' })]);
    const editedFinal = updateSystem(
      finalState,
      'combat',
      { ...finalState.systems[0], description: 'Owns encounters and combat outcomes.' },
      '2026-12-10T04:00:00.000Z',
    );
    expect(editedFinal.systems[0].changes.at(-1)).toEqual({
      at: '2026-12-10T04:00:00.000Z',
      summary: 'Updated system definition.',
    });
  });

  it('finalizes a draft and records the transition', () => {
    const initial = state([system({ id: 'currency', name: 'Currency System', status: 'draft' })]);

    const next = finalizeSystem(initial, 'currency', '2026-12-10T05:00:00.000Z');

    expect(next.systems[0]).toMatchObject({ status: 'final', updatedAt: '2026-12-10T05:00:00.000Z' });
    expect(next.systems[0].changes.at(-1)?.summary).toBe('Finalized system.');
  });
});
