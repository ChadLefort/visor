# SidebarRow

Left out of Storybook: [`apps/app/src/web/tickets/TicketItem.tsx`](../../../../apps/app/src/web/tickets/TicketItem.tsx) needs the app's dashboard queries, routing and mutations. No standalone story.

One ticket, task or chat in the sidebar list: key and marks on top, the summary, then the stage.

**Use it** for every item row in the sidebar and in Needs you. Class `ticket-item` inside `.sidebar`.

- Row: `space-2` by `space-3` padding, `radius-md`, 1px transparent border, 2px apart. Hover fills `surface-hover`.
- Selected: `panel-light` fill with an `accent-border` border, and the key turns `teal`. No left stripe.
- Top line: the key in mono `dim` at `text-xs`, marks on the right. The status icon comes last: running and completed `teal`, approval and waiting `warning`, blocked `danger`, stopped `dim`.
- Summary: `text` at 14px, two lines at most.
- Stage: 14px `dim`, led by a Lucide `git-branch` icon. A ticket that finished and hasn't been opened since reads "Finished", with no icon.
- Needs you rows lead with the action at 600 and the reason under it in `muted`; their mark is `warning`, `accent` when ready to merge or QA, `danger` when blocked or failing, `blue` when upcoming.
- Compact density puts everything on one line at 6 by 10px padding.

**The consumer provides** the key, summary, stage name and status, and the link. Vim list selection rings the row with the focus ring.
