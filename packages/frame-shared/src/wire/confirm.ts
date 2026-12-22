import type { FrameCallResult, FrameHomeCall } from './frame';

type Service = FrameHomeCall['service'];

type ConfirmPrompt = Omit<Extract<FrameCallResult, { status: 'confirm' }>, 'status' | 'confirm'>;

const UNCONFIRMED = new Set<Service>([
  'lock',
  'stop_cover',
  'alarm_arm_home',
  'alarm_arm_away',
  'alarm_arm_night',
  'alarm_arm_vacation',
]);

export const asksFirst = (sensitive: boolean, service: Service) =>
  sensitive && !UNCONFIRMED.has(service);

export const confirmPrompt = (
  service: Service,
  name: string,
  deviceClass: unknown,
): ConfirmPrompt => {
  switch (service) {
    case 'unlock':
      return {
        title: `Unlock ${name}?`,
        body: 'Anyone can open it until it locks again.',
        label: 'Unlock',
      };
    case 'open_cover':
      return {
        title: `Open ${name}?`,
        body:
          deviceClass === 'garage'
            ? 'The garage stays open until someone closes it.'
            : 'It stays open until someone closes it.',
        label: 'Open',
      };
    case 'alarm_disarm':
      return {
        title: `Disarm ${name}?`,
        body: 'Its sensors stop watching until someone arms it again.',
        label: 'Disarm',
      };
    case 'close_cover':
      return { title: `Close ${name}?`, body: 'Check that nothing is in the way.', label: 'Close' };
    default:
      return {
        title: `Change ${name}?`,
        body: 'This controls who can get into the home.',
        label: 'Continue',
      };
  }
};
