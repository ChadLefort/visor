import { NeovimIcon, VscodeIcon, ZedIcon } from '@visor/ui/marks/BrandIcons';
import { ExternalLink } from 'lucide-react';
import type { FC } from 'react';

const ICONS = { system: ExternalLink, vscode: VscodeIcon, zed: ZedIcon, neovim: NeovimIcon };

type EditorIconProps = { editor?: keyof typeof ICONS; size?: number };

export const EditorIcon: FC<EditorIconProps> = ({ editor = 'system', size = 16 }) => {
  const Icon = ICONS[editor];

  return <Icon size={size} aria-hidden="true" />;
};
