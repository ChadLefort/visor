import { Line } from '@visor/cli-shared/components/Line';
import { press } from '@visor/cli-shared/components/press';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { isImageReference } from '@visor/shared/images/attachments';
import type { MessageImage } from '@visor/shared/images/attachments';

import { imageName } from './draft-image';

type ImageRowProps = {
  image: MessageImage;
  index: number;
  selected: boolean;
  onPress: () => void;
};

const aboutImage = (image: MessageImage) => {
  const type = image.mimeType.split('/')[1]?.toUpperCase();

  return isImageReference(image) ? `${type} · ${image.width} × ${image.height}` : type;
};

export const ImageRow = ({ image, index, selected, onPress }: ImageRowProps) => {
  const hex = useHex();

  return (
    <box
      flexDirection="row"
      backgroundColor={selected ? hex.focusBg : undefined}
      onMouseUp={press(onPress)}
    >
      <Line fg={selected ? hex.primary : hex.secondary}>
        <span fg={hex.purple}>{`${icons.image}  `}</span>
        {imageName(index)}
        <span fg={hex.muted}>{`  ${aboutImage(image)}`}</span>
      </Line>
    </box>
  );
};
