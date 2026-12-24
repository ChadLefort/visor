import type { Call } from '../replies/replies';

const FOUND = [
  'I’ll start with the board as it is today, then look at it at 390 and 320 pixels.',
  '',
  'What matters on a phone is the order. A tester opens the board between two chambers, with one hand on the rail, and wants to know one thing: which chamber is running, and who is in it. Everything else can wait for a scroll.',
  '',
  'So I’m checking three things: that nothing scrolls sideways, that the chamber in test comes first, and that chamber 09 can’t be mistaken for one that is ready.',
].join('\n');

const PLAN = [
  'The grid itself holds up. Here is what I see at each width:',
  '',
  '- **1120px**: four cards in a row. Chamber 04 is in test, and looks no more important than chamber 07, which is being cleaned.',
  '- **720px**: two rows of two. The notes wrap, and the cards keep the same height.',
  '- **390px**: one column. Chamber 04 is second, so its subject and time sit below the fold on a small phone.',
  '- **320px**: still one column. The note on chamber 09 takes three lines, which is fine for a chamber nobody should enter.',
  '',
  'The fix belongs in the stylesheet, not in the markup. The order of the cards in the page is the order of the chambers, and a screen reader should keep reading them that way.',
  '',
  'The chamber in test gets the full width and moves to the front. The rest of the grid closes up behind it, and the status colors stay as they are.',
  '',
  'One rule does both, at every width. I considered a separate row above the grid, but then a chamber would jump between two lists when its test starts, and the board would flicker for everyone who watches it.',
  '',
  'Writing the rule now. The page follows the stylesheet, so you’ll see it change in the browser as soon as it’s saved.',
].join('\n');

const DONE = [
  'Chamber 04 now leads the board and takes the full width.',
  '',
  '### What changed',
  '',
  '`styles/site.css` has two more lines in the rule for a chamber in test: it goes first, and it spans every column. Nothing else in the file moved.',
  '',
  '### How it behaves',
  '',
  '- When a test starts, that chamber’s card moves to the front. The others keep their order.',
  '- With two chambers in test, both take a full row, in the order of their numbers.',
  '- With none in test, the board looks the way it did this morning.',
  '- Chamber 09 stays red and stays last. It’s closed until the cake inquiry is done.',
  '',
  '### What I checked',
  '',
  'I went through the board at 1120, 720, 390 and 320 pixels. Nothing scrolls sideways, and no card is cut off. The time in test still counts up without moving the text around it, since the digits all have the same width.',
  '',
  'The contrast of the status words holds on both backgrounds. The red on chamber 09 is the weakest of them, and it still passes for text of this size.',
  '',
  '### What I left alone',
  '',
  'The status filter above the cards still lists every state, also the ones no chamber is in. Hiding the empty ones would save a line on a phone, but it would also move the buttons under your thumb whenever a chamber changes state.',
  '',
  'The subject’s name is on the card in full. If you’d rather not show names on a phone in the hallway, the number of the subject fits in the same place.',
  '',
  'The refresh is as it was: the board asks once when it opens, and hears about every change after that. On a slow connection the cards show the last known state, with the time it was read.',
  '',
  '### Next',
  '',
  'The tests for the grid are running beside this. Once they pass I’ll open the pull request, with a picture of the board at each of the four widths, so the change can be judged without checking out the branch.',
].join('\n');

const HANDBOOK = [
  'Here’s the write-up, chamber by chamber. Each one says what it tests, how long it takes and what to look out for.',
  '',
  '**Chamber 01, the buttons.** Two minutes. The subject places a cube on a button, and a door opens. If they carry the cube along through the door, let them. They find out by themselves.',
  '',
  '**Chamber 02, one portal.** Four minutes. The orange portal is fixed, the blue one moves on its own. Don’t explain it. Write down how long they wait before the first step.',
  '',
  '**Chamber 03, the first jump.** Five minutes. The pit is as deep as it looks. Check the long fall boots before you open the door, and check them again.',
  '',
  '**Chamber 04, the pellet.** Twelve minutes. The pellet has to reach the receptacle within its lifetime. Stand behind the glass, not next to it. Chell is in this one right now.',
  '',
  '**Chamber 05, two doors.** Eight minutes. Both doors have to be open at the same time, with one cube. Most subjects ask for a second cube. There is no second cube.',
  '',
  '**Chamber 06, the lift.** Six minutes. The lift only moves while the pellet is caught, so timing matters more than aim. Keep the shaft clear while it moves.',
  '',
  '**Chamber 07, the moving platform.** Ten minutes. It’s being cleaned at the moment and is back in twenty minutes. Reset the platform to the far side afterwards, or the next subject starts with the answer.',
  '',
  '**Chamber 08, the goo.** Nine minutes. The floor is not water. Tell every subject once, clearly, and note the time you said it.',
  '',
  '**Chamber 09, closed.** The cake is missing. Until the inquiry is done nobody goes in, also not to look for the cake.',
  '',
  '**Chamber 10, the fling.** Eleven minutes. Speed going in is speed coming out. Subjects who understand that finish in one try, and the others need the padding on the far wall. Check the padding.',
  '',
  '**Chamber 11, both portals.** Fifteen minutes. This is where the subject gets the second half of the device. Hand it over with the strap closed, and count the hands that let go of it.',
  '',
  '**Chamber 12, the stairs.** Thirteen minutes. The steps fold out one at a time, and only while the subject is moving. Someone who stops to think ends up at the bottom again.',
  '',
  '**Chamber 13, the two cubes.** Fourteen minutes. This one does have a second cube. It’s above the door, and nobody looks up. Give them ten minutes before you cough.',
  '',
  '**Chamber 14, the glass hall.** Sixteen minutes. Portals don’t hold on glass. Wipe it down before every test, since fingerprints show the way the last subject took.',
  '',
  '**Chamber 15, the long run.** Twenty minutes. Bring water for the subject and a chair for yourself. The timer doesn’t stop at the second door, whatever the sign says.',
  '',
  '### Before you start any of them',
  '',
  'Read the board first. A chamber in test has its card at the front, and its door stays locked from the outside. If the board and the door disagree, believe the door and call the desk.',
].join('\n');

const FIXING: Call[] = [
  { say: FOUND, name: 'read', args: { path: 'chambers.html' } },
  {
    say: PLAN,
    name: 'edit',
    args: {
      path: 'styles/site.css',
      edits: [
        {
          oldText: '.chamber-testing {\n  border-color: var(--brand);\n}',
          newText:
            '.chamber-testing {\n  order: -1;\n  grid-column: 1 / -1;\n  border-color: var(--brand);\n}',
        },
      ],
    },
  },
];

export const BUSY_CHATS = [
  {
    first: /^Can you check the chamber board on phones/,
    answer:
      'Yes. I’ll look at it at 720, 390 and 320 pixels, and keep the status colors. Want me to fix what I find as well?',
    followUpCalls: FIXING,
    followUp: DONE,
  },
  { first: /^Write up how each chamber is tested/, answer: HANDBOOK },
];
