import { type Member, memberStateAt, REPORT_AT, REVIEWERS, WORKERS } from './split-timeline';

const MEMBERS = [...WORKERS, ...REVIEWERS];

const done = (members: readonly Member[], t: number) =>
  `${members.filter((member) => memberStateAt(member, t) === 'Done').length} of ${members.length} done`;

/** Where the council is, as its panel's sections say it, until the report takes the line. */
const progress = (t: number) => {
  const reviewing = REVIEWERS.some((member) => memberStateAt(member, t) !== 'Waiting');

  return `Workers ${done(WORKERS, t)} · Reviewers ${reviewing ? done(REVIEWERS, t) : 'wait for the workers'}`;
};

/**
 * The Review stage's council in the MacBook's conversation: its lineup as one row per member, with
 * the model and state like the runs, then the report's one line once the reviewers finish.
 */
export const CouncilCard = ({ t, shown }: { t: number; shown: boolean }) => {
  const reported = t >= REPORT_AT;

  return (
    <div className={`council-card${shown ? ' shown' : ''}`}>
      <h3>
        Council: co-review{reported ? ' done' : ''}
        <span className="council-tag">Review only</span>
      </h3>
      <ul className="council-lineup">
        {MEMBERS.map((member) => {
          const state = memberStateAt(member, t);

          return (
            <li key={member.name} className={`council-member council-${state.toLowerCase()}`}>
              <b>{member.name}</b>
              <span className="split-chip">{member.model}</span>
              <span className="council-state">{state}</span>
            </li>
          );
        })}
      </ul>
      <div className="council-foot">
        <p className={`council-progress${reported ? '' : ' shown'}`}>{progress(t)}</p>
        <p className={`council-report${reported ? ' shown' : ''}`}>
          <span className="council-tag council-tag-accent">Council report</span>
          No verified in-scope issues.
        </p>
      </div>
    </div>
  );
};
