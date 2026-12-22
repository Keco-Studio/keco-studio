/** @jest-environment jsdom */

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import DesktopSkillsManager from '@/components/mcp/DesktopSkillsManager';
import {
  installSkill,
  refreshSkillCatalog,
  setSkillEnabled,
  uninstallSkill,
} from '@/lib/desktopRuntime';

jest.mock('@/lib/desktopRuntime', () => ({
  installSkill: jest.fn(),
  refreshSkillCatalog: jest.fn(),
  setSkillEnabled: jest.fn(),
  uninstallSkill: jest.fn(),
}));

const createMap = {
  id: 'keco-create-map',
  activeVersion: '1.0.0',
  enabled: true,
  status: 'ready',
};

describe('DesktopSkillsManager', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(refreshSkillCatalog).mockResolvedValue({ status: 'refreshed' });
    jest.mocked(installSkill).mockResolvedValue({
      status: 'completed',
      operationId: '0123456789abcdef0123456789abcdef',
    });
    jest.mocked(setSkillEnabled).mockResolvedValue({ status: 'completed' });
    jest.mocked(uninstallSkill).mockResolvedValue({
      status: 'completed',
      skillId: 'keco-create-map',
    });
  });

  it('shows official Skills and installs by stable id', async () => {
    const onChanged = jest.fn().mockResolvedValue(undefined);
    render(<DesktopSkillsManager skills={[]} onChanged={onChanged} />);

    expect(screen.getByRole('heading', { name: 'Official Skills' })).toBeTruthy();
    expect(screen.getByText('Keco Create Map')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Install Keco Create Map' }));

    await waitFor(() => expect(installSkill).toHaveBeenCalledWith('keco-create-map'));
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it('shows the complete fixed catalog of 16 official Skills', () => {
    render(<DesktopSkillsManager skills={[]} onChanged={jest.fn()} />);

    const catalog = screen.getByRole('list', { name: 'Official Skills' });
    expect(within(catalog).getAllByRole('listitem')).toHaveLength(16);
    expect(within(catalog).getByText('Keco Convert Document To Script')).toBeTruthy();
    expect(within(catalog).getByText('Keco Stage Script Scene')).toBeTruthy();
    expect(within(catalog).getByText('Pixellab Map Assets')).toBeTruthy();
  });

  it('installs a newly cataloged official Skill by stable id', async () => {
    render(<DesktopSkillsManager skills={[]} onChanged={jest.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'Install Pixellab Map Assets' }));

    await waitFor(() => expect(installSkill).toHaveBeenCalledWith('pixellab-map-assets'));
  });

  it('refreshes only the fixed official catalog', async () => {
    render(<DesktopSkillsManager skills={[]} onChanged={jest.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Refresh official Skills' }));

    await waitFor(() => expect(refreshSkillCatalog).toHaveBeenCalledWith());
    expect(await screen.findByText('Official Skills catalog checked.')).toBeTruthy();
  });

  it('disables and uninstalls an installed Skill through native operations', async () => {
    const onChanged = jest.fn().mockResolvedValue(undefined);
    render(<DesktopSkillsManager skills={[createMap]} onChanged={onChanged} />);

    fireEvent.click(screen.getByRole('button', { name: 'Disable keco-create-map' }));
    await waitFor(() => expect(setSkillEnabled).toHaveBeenCalledWith('keco-create-map', false));

    const uninstallButton = screen.getByRole('button', { name: 'Uninstall keco-create-map' });
    await waitFor(() => expect((uninstallButton as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(uninstallButton);
    await waitFor(() => expect(uninstallSkill).toHaveBeenCalledWith('keco-create-map'));
    expect(onChanged).toHaveBeenCalledTimes(2);
  });

  it('shows a stable catalog error without native diagnostic details', async () => {
    jest.mocked(refreshSkillCatalog).mockRejectedValue(Object.assign(
      new Error('The official Skills catalog is not available yet.'),
      { code: 'catalog_unavailable', detail: 'C:/Users/private/catalog.json' },
    ));
    render(<DesktopSkillsManager skills={[]} onChanged={jest.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Refresh official Skills' }));

    expect((await screen.findByRole('alert')).textContent).toBe(
      'The official Skills catalog is not available yet.',
    );
    expect(screen.queryByText('C:/Users/private/catalog.json')).toBeNull();
  });
});
