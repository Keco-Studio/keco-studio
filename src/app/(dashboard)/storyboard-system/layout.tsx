import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Keco Storyboard - Keco Studio',
  description: 'Stage dialogue, characters, shots, branches, and playable previews.',
};

export default function StoryboardSystemLayout({ children }: { children: React.ReactNode }) {
  return children;
}
