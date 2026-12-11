export const SYSTEM_CATEGORIES = [
  'Core Gameplay',
  'Numeric Growth',
  'Resource Economy',
  'Content & Narrative',
  'Experience & Presentation',
  'Foundation',
] as const;

export type SystemCategory = (typeof SYSTEM_CATEGORIES)[number];
export type SystemStatus = 'draft' | 'final';
export type TemplateSource = 'mine' | 'shared';

export type RuleSections = {
  triggers: string;
  effects: string;
  parameters: string;
  boundaries: string;
};

export type DependencyEdge = {
  systemId: string;
  purpose: string;
};

export type SystemChange = {
  at: string;
  summary: string;
};

export type SystemDraft = {
  name: string;
  category: SystemCategory;
  applicableScope: string;
  description: string;
  rules: RuleSections;
  baseSystemId: string | null;
  dependencies: DependencyEdge[];
};

export type SystemRecord = SystemDraft & {
  id: string;
  status: SystemStatus;
  projectIds: string[];
  sourceTemplateId: string | null;
  createdAt: string;
  updatedAt: string;
  changes: SystemChange[];
};

export type DependencyBlueprint = {
  targetName: string;
  purpose: string;
};

export type SystemTemplate = {
  id: string;
  name: string;
  category: SystemCategory;
  description: string;
  source: TemplateSource;
  sourceSystemName: string;
  applicableScope: string;
  systemDescription: string;
  rules: RuleSections;
  dependencyBlueprints: DependencyBlueprint[];
  createdAt: string;
};

export type SystemDesignerState = {
  systems: SystemRecord[];
  templates: SystemTemplate[];
  selectedSystemId: string | null;
};

type TransitionMeta = { id: string; now: string };

function cloneRules(rules: RuleSections): RuleSections {
  return { ...rules };
}

function cloneDependencies(dependencies: DependencyEdge[]): DependencyEdge[] {
  return dependencies.map((dependency) => ({ ...dependency }));
}

export function filterSystems(
  systems: SystemRecord[],
  query: string,
  category: SystemCategory | 'All',
): SystemRecord[] {
  const normalizedQuery = query.trim().toLowerCase();
  return systems.filter((system) => {
    if (category !== 'All' && system.category !== category) return false;
    if (!normalizedQuery) return true;
    return [system.name, system.category, system.description, system.applicableScope]
      .join(' ')
      .toLowerCase()
      .includes(normalizedQuery);
  });
}

export function selectInboundReferences(
  state: SystemDesignerState,
  systemId: string,
): SystemRecord[] {
  return state.systems.filter((system) =>
    system.baseSystemId === systemId
    || system.dependencies.some((dependency) => dependency.systemId === systemId));
}

export function validateSystemName(
  systems: SystemRecord[],
  name: string,
  excludeId?: string,
): string | null {
  const normalizedName = name.trim().toLowerCase();
  if (!normalizedName) return 'System name is required.';
  const duplicate = systems.some((system) =>
    system.id !== excludeId && system.name.trim().toLowerCase() === normalizedName);
  return duplicate ? 'A system with this name already exists.' : null;
}

export function applyBaseSystem(draft: SystemDraft, base: SystemRecord): SystemDraft {
  if (base.status !== 'final') {
    throw new Error('Only finalized systems can be used as a base.');
  }
  return {
    ...draft,
    rules: cloneRules(base.rules),
    baseSystemId: base.id,
    dependencies: cloneDependencies(base.dependencies),
  };
}

export function createSystem(
  state: SystemDesignerState,
  draft: SystemDraft,
  meta: TransitionMeta,
): SystemDesignerState {
  const nameError = validateSystemName(state.systems, draft.name);
  if (nameError) throw new Error(nameError);
  const record: SystemRecord = {
    ...draft,
    name: draft.name.trim(),
    rules: cloneRules(draft.rules),
    dependencies: cloneDependencies(draft.dependencies),
    id: meta.id,
    status: 'draft',
    projectIds: ['project-aurora'],
    sourceTemplateId: null,
    createdAt: meta.now,
    updatedAt: meta.now,
    changes: [],
  };
  return {
    ...state,
    systems: [...state.systems, record],
    selectedSystemId: record.id,
  };
}

export function updateSystem(
  state: SystemDesignerState,
  systemId: string,
  draft: SystemDraft,
  now: string,
): SystemDesignerState {
  const current = state.systems.find((system) => system.id === systemId);
  if (!current) throw new Error('System not found.');
  const nameError = validateSystemName(state.systems, draft.name, systemId);
  if (nameError) throw new Error(nameError);
  return {
    ...state,
    systems: state.systems.map((system) => system.id === systemId ? {
      ...system,
      ...draft,
      name: draft.name.trim(),
      rules: cloneRules(draft.rules),
      dependencies: cloneDependencies(draft.dependencies),
      updatedAt: now,
      changes: system.status === 'final'
        ? [...system.changes, { at: now, summary: 'Updated system definition.' }]
        : system.changes,
    } : system),
  };
}

export function finalizeSystem(
  state: SystemDesignerState,
  systemId: string,
  now: string,
): SystemDesignerState {
  if (!state.systems.some((system) => system.id === systemId)) {
    throw new Error('System not found.');
  }
  return {
    ...state,
    systems: state.systems.map((system) => system.id === systemId ? {
      ...system,
      status: 'final',
      updatedAt: now,
      changes: [...system.changes, { at: now, summary: 'Finalized system.' }],
    } : system),
  };
}

export function deleteSystem(
  state: SystemDesignerState,
  systemId: string,
): SystemDesignerState {
  const remaining = state.systems
    .filter((system) => system.id !== systemId)
    .map((system) => ({
      ...system,
      baseSystemId: system.baseSystemId === systemId ? null : system.baseSystemId,
      dependencies: system.dependencies.filter((dependency) => dependency.systemId !== systemId),
    }));
  return {
    ...state,
    systems: remaining,
    selectedSystemId: state.selectedSystemId === systemId
      ? remaining[0]?.id ?? null
      : state.selectedSystemId,
  };
}

export function createTemplate(
  state: SystemDesignerState,
  systemId: string,
  input: { name: string; description: string; category?: SystemCategory },
  meta: TransitionMeta,
): SystemDesignerState {
  const source = state.systems.find((system) => system.id === systemId);
  if (!source) throw new Error('System not found.');
  if (source.status !== 'final') throw new Error('Finalize this system before saving it as a template.');
  const template: SystemTemplate = {
    id: meta.id,
    name: input.name.trim(),
    category: input.category ?? source.category,
    description: input.description.trim(),
    source: 'mine',
    sourceSystemName: source.name,
    applicableScope: source.applicableScope,
    systemDescription: source.description,
    rules: cloneRules(source.rules),
    dependencyBlueprints: source.dependencies.flatMap((dependency) => {
      const target = state.systems.find((system) => system.id === dependency.systemId);
      return target ? [{ targetName: target.name, purpose: dependency.purpose }] : [];
    }),
    createdAt: meta.now,
  };
  return { ...state, templates: [...state.templates, template] };
}

export function importTemplate(
  state: SystemDesignerState,
  templateId: string,
  meta: TransitionMeta & { name?: string },
): SystemDesignerState {
  const template = state.templates.find((candidate) => candidate.id === templateId);
  if (!template) throw new Error('Template not found.');
  const draft: SystemDraft = {
    name: meta.name?.trim() || `${template.sourceSystemName} Copy`,
    category: template.category,
    applicableScope: template.applicableScope,
    description: template.systemDescription,
    rules: cloneRules(template.rules),
    baseSystemId: null,
    dependencies: template.dependencyBlueprints.flatMap((blueprint) => {
      const target = state.systems.find((system) =>
        system.name.trim().toLowerCase() === blueprint.targetName.trim().toLowerCase());
      return target ? [{ systemId: target.id, purpose: blueprint.purpose }] : [];
    }),
  };
  const next = createSystem(state, draft, meta);
  return {
    ...next,
    systems: next.systems.map((system) =>
      system.id === meta.id ? { ...system, sourceTemplateId: template.id } : system),
  };
}
