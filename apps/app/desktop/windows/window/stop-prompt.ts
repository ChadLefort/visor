import type { StopReason } from './session';

const PROMPTS = {
  stop: { message: () => 'Stop Visor and its agents?', button: 'Stop Visor' },
  restart: { message: () => 'Restart Visor?', button: 'Restart Visor' },
  switch: { message: (distro: string) => `Stop Visor in ${distro}?`, button: 'Stop and switch' },
};

const whoStops = (distro: string, working: number | undefined) => {
  if (working === undefined) return `Agents that are working in ${distro} stop now.`;

  return working === 1
    ? `1 agent is working in ${distro} and stops now.`
    : `${working} agents are working in ${distro} and stop now.`;
};

export const stopPrompt = (reason: StopReason, distro: string, working: number | undefined) => {
  const { message, button } = PROMPTS[reason];
  const back = reason === 'restart' ? 'when Visor is back' : 'when Visor starts there again';

  return {
    message: message(distro),
    detail: `${whoStops(distro, working)} Running conversations carry on where they left off ${back}.`,
    button,
  };
};
