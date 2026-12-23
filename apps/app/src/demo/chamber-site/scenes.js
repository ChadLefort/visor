const room = (
  inside,
) => `<svg viewBox="0 0 320 180" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
<path class="side" d="M0 0h320v180H0z"/>
<path class="wall" d="M84 24h152v88H84z"/>
<path class="floor" d="M84 112h152l84 68H0z"/>
<path class="seams" d="M84 24h152v88H84zM0 0l84 24M320 0l-84 24M0 180l84-68M320 180l-84-68M122 24v88M160 24v88M198 24v88M84 68h152M44 13v131M276 13v131M0 90l84-22M320 90l-84-22M122 112l-42 68M160 112v68M198 112l42 68M52 138h216M122 24L80 0M198 24l42-24"/>
<path class="lamp breathe" d="M184 7h52l-14 9h-40z"/>
${inside}</svg>`;

const cube = (x, y, size = 1) => `<g transform="translate(${x} ${y}) scale(${size})">
<path class="solid" d="M0-26 24-14 0-2-24-14z"/><path class="solid-side" d="M-24-14 0-2v26l-24-12z"/><path class="solid-dark" d="M24-14 0-2v26l24-12z"/>
<path class="blue-line" stroke-width="2.5" d="M-12-1v14M12-1v14"/><ellipse class="blue" cy="-14" rx="8" ry="4"/></g>`;

const pedestal = `<path class="solid-dark" d="M130 122h60l-6 34h-48z"/><path class="solid-side" d="M130 122h30v34h-24z"/><ellipse class="solid" cx="160" cy="122" rx="34" ry="8"/>`;

const cake = `<path class="sponge" d="M138 100h44v18a22 6 0 0 1-44 0z"/><path class="cream" d="M138 107h44v4a22 6 0 0 1-44 0z"/><ellipse class="cream" cx="160" cy="100" rx="22" ry="6"/>
<g class="cherry"><circle cx="144" cy="98" r="3"/><circle cx="153" cy="102" r="3"/><circle cx="167" cy="102" r="3"/><circle cx="176" cy="98" r="3"/></g><path class="cream" d="M158.500 82h3v17h-3z"/>`;

const scenes = {
  panels: room(
    `<path class="tone" opacity=".3" d="M160 68h38v44h-38z"/><path class="tone breathe" opacity=".6" d="M160 112h38l16 26h-54z"/><path class="tone breathe" style="animation-delay:-1.3s" opacity=".6" d="M198 112h38l32 26h-54z"/><path class="tone-line" stroke-width="2.5" stroke-linejoin="round" d="M160 68h38v44h-38zM160 112h38l16 26h-54zM198 112h38l32 26h-54z"/>`,
  ),
  portals:
    room(`<path class="blue-line" stroke-width="2" stroke-dasharray="2 7" stroke-linecap="round" opacity=".7" d="M148 66q56-36 112 12"/>
<g class="breathe"><ellipse class="blue" opacity=".3" cx="126" cy="72" rx="26" ry="43"/><ellipse class="orange" opacity=".3" cx="272" cy="84" rx="21" ry="46"/></g>
<ellipse class="deep" cx="126" cy="72" rx="18" ry="34"/><ellipse class="blue-line" stroke-width="5" cx="126" cy="72" rx="18" ry="34"/>
<ellipse class="deep-warm" cx="272" cy="84" rx="14" ry="37"/><ellipse class="orange-line" stroke-width="5" cx="272" cy="84" rx="14" ry="37"/>
<ellipse class="deep" opacity=".35" cx="196" cy="128" rx="24" ry="5"/><g class="hover">${cube(196, 90)}</g>`),
  cleaning:
    room(`<g class="drift"><path class="tone" opacity=".5" d="M-50 134q20-9 40 0t40 0 40 0 40 0 40 0 40 0 40 0 40 0 40 0 40 0 40 0 40 0v60H-50z"/><path class="tone" opacity=".45" d="M-70 150q20-9 40 0t40 0 40 0 40 0 40 0 40 0 40 0 40 0 40 0 40 0 40 0 40 0 40 0v60H-70z"/></g>
${[
  [120, 118, 6, 0],
  [168, 126, 9, 1.1],
  [206, 116, 5, 2.2],
  [236, 128, 8, 0.6],
  [260, 112, 4, 1.7],
]
  .map(
    ([x, y, r, delay]) =>
      `<g class="rise" style="animation-delay:-${delay}s"><circle class="tone-line" stroke-width="2" cx="${x}" cy="${y}" r="${r}"/><circle class="lamp" cx="${x - r / 3}" cy="${y - r / 3}" r="${r / 4}"/></g>`,
  )
  .join('')}`),
  bridge: room(
    `<path class="blue" opacity=".22" d="M74 104 276 74v20L74 134z"/><path class="blue breathe" opacity=".75" d="M74 104 276 74v4L74 110z"/><path class="blue-line" stroke-width="2" d="M74 110 276 78M124 102v18M174 94v17M224 86v16"/><path class="solid" d="M68 96h9v44h-9zM273 66h9v36h-9z"/>`,
  ),
  cubes: room(`${cube(168, 120)}${cube(222, 126)}${cube(196, 90)}`),
  empty: room(
    `<g transform="translate(46 -8)"><path class="beam" d="M134 18h52l30 118H104z"/>${pedestal}<path class="tone-line" stroke-width="2" stroke-dasharray="4 5" d="M138 100a22 6 0 0 1 44 0v18a22 6 0 0 1-44 0z"/><g class="cream"><circle cx="150" cy="123" r="1.600"/><circle cx="163" cy="125" r="1.300"/><circle cx="171" cy="121" r="1.600"/></g></g><path class="tone blink" d="M184 7h52l-14 9h-40z"/>`,
  ),
  cake: room(
    `<g transform="translate(46 -8)"><path class="flame" opacity=".14" d="M134 18h52l30 118H104z"/>${pedestal}<g class="served">${cake}<circle class="flame breathe" opacity=".3" cx="160" cy="76" r="15"/><path class="flame lit" d="M160 66q7 8 0 15-7-7 0-15z"/></g></g>`,
  ),
};

const SCENE_OF = { '01': 'panels', '04': 'portals', '07': 'cleaning', 11: 'bridge', 12: 'cubes' };

const sceneOf = (chamber, number) =>
  chamber.classList.contains('chamber-missing') ? 'empty' : (SCENE_OF[number] ?? 'cake');

const dress = () => {
  for (const scene of document.querySelectorAll('[data-scene]:empty')) {
    scene.innerHTML = scenes[scene.dataset.scene];
  }

  for (const chamber of document.querySelectorAll('.chamber:not(:has(.scene))')) {
    const heading = chamber.querySelector('h2');
    const number = heading.textContent.replaceAll(/\D/g, '');
    const scene = document.createElement('div');

    heading.innerHTML = `<small>Chamber </small>${number}`;
    scene.className = 'scene';
    scene.innerHTML = scenes[sceneOf(chamber, number)];
    chamber.prepend(scene);
  }
};

const cardsIn = () =>
  new Map(
    [...document.querySelectorAll('.chamber')].map((card) => [
      card.querySelector('h2').textContent.replaceAll(/\D/g, ''),
      card,
    ]),
  );

globalThis.glide = (draw) => {
  const before = new Map(
    [...cardsIn()].map(([number, card]) => [number, card.getBoundingClientRect()]),
  );

  for (const card of cardsIn().values()) for (const move of card.getAnimations()) move.cancel();

  draw();

  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  for (const [number, card] of cardsIn()) {
    const from = before.get(number);
    const to = card.getBoundingClientRect();

    if (!from || (from.x === to.x && from.y === to.y && from.width === to.width)) continue;

    card.animate(
      [
        {
          width: `${from.width}px`,
          transform: `translate(${from.x - to.x}px, ${from.y - to.y}px)`,
        },
        { width: `${to.width}px`, transform: 'none' },
      ],
      { duration: 450, easing: 'cubic-bezier(0.2, 0, 0, 1)' },
    );
  }
};

dress();
new MutationObserver(dress).observe(document.body, { childList: true, subtree: true });
