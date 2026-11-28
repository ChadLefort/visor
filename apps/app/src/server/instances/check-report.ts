import * as z from 'zod/mini';

const text = z.string().check(z.maxLength(500));

const MemberCheckSchema = z.object({
  name: text,
  url: text,
  /** This instance, the leader, the authority's holder, as they apply. */
  roles: z.array(text),
  reachable: z.boolean(),
  /** What its certificate checked out against, or why it didn't. */
  trust: text,
  /** Whether it took a call this instance signed, or why not. */
  link: text,
  build: z.optional(text),
  sharing: z.optional(text),
});

/** What `backend-cli instances` prints: this instance, each linked one, and the Visors nearby. */
export const InstancesReportSchema = z.object({
  self: z.object({
    name: text,
    url: z.optional(text),
    build: z.optional(text),
    sharing: text,
    group: text,
  }),
  members: z.array(MemberCheckSchema),
  nearby: z.array(z.object({ name: text, url: text, linked: z.boolean() })),
  nearbyError: z.optional(text),
});

export type InstancesReport = z.infer<typeof InstancesReportSchema>;

export type MemberCheck = z.infer<typeof MemberCheckSchema>;

const memberLines = (member: MemberCheck) => [
  `${member.name}  ${member.url}${member.roles.length ? `  (${member.roles.join(', ')})` : ''}`,
  `  reachable:        ${member.reachable ? 'yes' : 'no'}`,
  `  TLS verified by:  ${member.trust}`,
  `  signed call:      ${member.link}`,
  ...(member.build ? [`  build:            ${member.build}`] : []),
  ...(member.sharing ? [`  sharing:          ${member.sharing}`] : []),
  '',
];

const nearbyLines = (report: InstancesReport) => {
  if (report.nearbyError) return [`Nearby: ${report.nearbyError}`];

  if (report.nearby.length === 0) return ['Nearby: no other Visor is sharing on this network.'];

  return [
    'Nearby:',
    ...report.nearby.map(
      (item) => `  ${item.name}  ${item.url}${item.linked ? '  (linked)' : '  (not linked)'}`,
    ),
  ];
};

/** The report as the owner reads it in a terminal. */
export const formatInstancesReport = (report: InstancesReport) =>
  [
    `This instance: ${report.self.name}${report.self.url ? `  ${report.self.url}` : ''}`,
    `  build:    ${report.self.build ?? 'from source'}`,
    `  sharing:  ${report.self.sharing}`,
    `  group:    ${report.self.group}`,
    '',
    ...(report.members.length ? report.members.flatMap(memberLines) : ['Not linked.', '']),
    ...nearbyLines(report),
  ].join('\n');
