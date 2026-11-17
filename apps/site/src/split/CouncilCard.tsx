import { type Member, memberStateAt, REPORT_AT, REVIEWERS, WORKERS } from './split-timeline';

const FINDINGS = [
  ['Important', 'web/settings.tsx:31', 'The page reads a field the API renamed.', 'Worker 2'],
  ['Minor', 'docs/api.md:12', 'The docs still name the old route.', 'Worker 1'],
] as const;

/** What a section of the panel says: how many are done, or what it waits for. */
const groupNote = (members: readonly Member[], t: number, waitsFor?: string) => {
  const states = members.map((member) => memberStateAt(member, t));

  if (waitsFor && states.every((state) => state === 'Waiting')) return waitsFor;

  return `${states.filter((state) => state === 'Done').length} of ${members.length} done`;
};

const Group = ({
  name,
  members,
  t,
  waitsFor,
}: {
  name: string;
  members: readonly Member[];
  t: number;
  waitsFor?: string;
}) => (
  <div className="council-group">
    <p className="council-group-name">
      {name}
      <span>{groupNote(members, t, waitsFor)}</span>
    </p>
    {members.map((member) => {
      const state = memberStateAt(member, t);

      return (
        <p key={member.name} className={`council-member council-${state.toLowerCase()}`}>
          <b>{member.name}</b>
          <span>{member.model}</span>
          <span className="council-state">{state}</span>
        </p>
      );
    })}
  </div>
);

/**
 * The Review stage's council in the MacBook's conversation: its panel with the workers, then the
 * reviewers, and the report with its findings once they finish.
 */
export const CouncilCard = ({ t, shown }: { t: number; shown: boolean }) => {
  const reported = t >= REPORT_AT;

  return (
    <div className={`council-card${shown ? ' shown' : ''}`}>
      <h3>
        Council: co-review{reported ? ' done' : ''}
        <span className="council-tag">Review only</span>
      </h3>
      <div className="council-members">
        <Group name="Workers" members={WORKERS} t={t} />
        <Group name="Reviewers" members={REVIEWERS} t={t} waitsFor="wait for the workers" />
      </div>
      <div className={`council-report${reported ? ' shown' : ''}`}>
        <span className="council-tag council-tag-accent">Council report</span>
        <ul>
          {FINDINGS.map(([severity, where, text, source]) => (
            <li key={where} className={`council-finding council-${severity.toLowerCase()}`}>
              <i aria-hidden="true" />
              <b>{severity}</b>
              <code>{where}</code>
              <span>
                {text} <em>{source}</em>
              </span>
            </li>
          ))}
        </ul>
        <span className="council-fix">Fix 2 findings</span>
      </div>
    </div>
  );
};
