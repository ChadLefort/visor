import { press } from '@visor/cli-shared/components/press';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';

import { useChat } from '../screen/store';
import { imageName } from './draft-image';
import type { DraftImage } from './draft-image';
import { useOpenImage } from './useOpenImage';

const NAME_SHOWN = 24;

const clip = (name: string) =>
  name.length > NAME_SHOWN ? `${name.slice(0, NAME_SHOWN - 1)}…` : name;

type ImageChipsProps = { draftKey: string; images: readonly DraftImage[] };

export const ImageChips = ({ draftKey, images }: ImageChipsProps) => {
  const hex = useHex();
  const change = useChat((state) => state.changeImages);
  const open = useOpenImage();

  return (
    <box flexDirection="row" flexWrap="wrap" columnGap={1} flexShrink={0}>
      {images.map(({ id, name, image }, index) => (
        <box key={id} flexDirection="row" flexShrink={0} backgroundColor={hex.focusBg}>
          <text fg={hex.text} wrapMode="none" onMouseUp={press(() => open(image, index))}>
            <span fg={hex.purple}>{` ${icons.image}  `}</span>
            {imageName(index)}
            <span fg={hex.muted}>{name ? `  ${clip(name)}` : ''}</span>
          </text>
          <text
            fg={hex.muted}
            onMouseUp={press(() =>
              change(draftKey, (current) => current.filter((each) => each.id !== id)),
            )}
          >
            {' × '}
          </text>
        </box>
      ))}
    </box>
  );
};
