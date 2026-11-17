const MEMBERS = [
  {
    group: 'Workers',
    rows: [
      ['Worker 1', 'Claude Opus 5.5'],
      ['Worker 2', 'GPT-6.1 Sol'],
    ],
  },
  { group: 'Reviewers', rows: [['Reviewer 1', 'Claude Sonnet 5.5']] },
] as const;

const FINDINGS = [
  ['Important', 'src/auth.ts:42', 'The token check runs after the redirect.', 'Worker 1'],
  ['Minor', 'src/session.ts:18', 'The expiry is read twice.', 'Worker 2'],
] as const;

/**
 * A council at its end, held still beside the split: the lineup's workers and reviewers done, and
 * the report with its findings to fix. The split above carries the motion.
 */
export const Council = () => (
  <div className="council">
    <div className="council-copy">
      <h3>Councils</h3>
      <p>
        Mention <code>@council:co-review</code> with a request. Its workers each answer on their
        own, then reviewers weigh what they returned, and their report comes back here.
      </p>
    </div>
    <div className="council-card">
      <h4>
        Council: co-review <span className="council-tag">Review only</span>
      </h4>
      <div className="council-members">
        {MEMBERS.map(({ group, rows }) => (
          <div key={group} className="council-group">
            <p className="council-group-name">
              {group}
              <span>
                {rows.length} of {rows.length} done
              </span>
            </p>
            {rows.map(([name, model]) => (
              <p key={name} className="council-member">
                <b>{name}</b>
                <span>{model}</span>
                <span className="council-done">Done</span>
              </p>
            ))}
          </div>
        ))}
      </div>
      <div className="council-report">
        <p className="council-report-head">
          <span className="council-tag council-tag-accent">Council report</span>
        </p>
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
  </div>
);
