# Avatar

Left out of Storybook: [`apps/app/src/web/profile/Avatar.tsx`](../../../../apps/app/src/web/profile/Avatar.tsx) needs the app's profile queries. No standalone story.

The mark beside a message that says who is speaking: the Visor mark for the agent, the owner's photo or initials for the owner.

- Agent: `agent-avatar`, the Visor mark alone, with no tile, border or background behind it. A terminal agent's icon is bare too.
- Owner: `Avatar` in `apps/app/src/web/profile/Avatar.tsx` shows the profile photo, or the owner's initials (`text-xs` at 600) in `purple` on purple mixed 18% into `panel-solid`, with a Lucide `user` icon when there are no initials.
- Size: 30px square, 26px on phones. The owner's tile is `radius-sm`.

**The consumer provides** nothing for the agent; the owner's photo and name come from the profile. Avatars are `aria-hidden`; the message heading carries the name.

**Contrast.** The initials miss 4.5:1 on their tile in GitHub Light, Catppuccin Latte, Solarized Light, Dracula and Nord (3.52 to 4.37). The name beside the tile carries the meaning.

**Don't** add fake team members or presence dots.
