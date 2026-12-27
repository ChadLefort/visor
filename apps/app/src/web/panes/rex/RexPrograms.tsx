import type { RexWindow } from '@visor/shared/rex/rex';
import { rexPrograms } from '@visor/shared/rex/rex-layout';
import './assets/rex-row.css';

const SHOWN = 3;

export const RexPrograms = ({ window }: { window: RexWindow }) => {
  const programs = rexPrograms(window).slice(0, SHOWN);

  return (
    programs.length > 0 && (
      <span className="rex-programs">
        {programs.map((program) => (
          <span key={program}>{program}</span>
        ))}
      </span>
    )
  );
};
