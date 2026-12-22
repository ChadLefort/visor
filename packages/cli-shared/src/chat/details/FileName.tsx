import { Line } from '@visor/cli-shared/components/Line';
import { useHex } from '@visor/cli-shared/theme/colors';

export const FileName = ({ path, width }: { path: string; width: number }) => {
  const hex = useHex();
  const slash = path.lastIndexOf('/');
  const name = path.slice(slash + 1);
  const folder = path.slice(0, Math.max(0, slash));
  const room = width - name.length - 2;

  return (
    <Line fg={hex.text}>
      {name}
      <span fg={hex.muted}>
        {folder && room > 3
          ? `  ${folder.length > room ? `…${folder.slice(folder.length - room + 1)}` : folder}`
          : ''}
      </span>
    </Line>
  );
};
