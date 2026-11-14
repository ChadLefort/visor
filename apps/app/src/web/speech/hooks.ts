import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { SpeechStatus, VoiceId } from '@visor/shared/speech';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { SpeechApp } from '@/server/speech/route';
import { useDashboardPart } from '@/web/data/dashboard';
import { refreshDashboard } from '@/web/data/update-dashboard';

const speech = hc<SpeechApp>('/api').speech;

/** Whether this machine can hear recordings and read replies aloud. */
export const useSpeechReady = () => useDashboardPart((dashboard) => dashboard.speech).data;

const SPEECH_KEY = ['speech'] as const;

export const useSpeech = () =>
  useQuery({
    queryKey: SPEECH_KEY,
    queryFn: ({ signal }) => call(speech.$get(undefined, { init: { signal } })),
  });

/** Turns Listen on or off for every conversation that `/voice` hasn't changed. */
export const useSaveListen = () => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: (enabled: boolean) => call(speech.listen.$post({ json: { enabled } })),
    onSettled: () => refreshDashboard(client),
  });
};

/** Chooses the voice every reply, voice note and Discord answer speaks in. */
export const useSaveVoice = () => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: (voice: VoiceId) => call(speech.voice.$post({ json: { voice } })),
    onSuccess: ({ voice }) =>
      client.setQueryData<SpeechStatus>(SPEECH_KEY, (status) => status && { ...status, voice }),
    onSettled: () => refreshDashboard(client),
  });
};

export const useVoiceClip = (id: string) =>
  useQuery({
    queryKey: ['voice-clip', id],
    queryFn: ({ signal }) =>
      call(speech.clips[':id'].$get({ param: { id } }, { init: { signal } })),
    staleTime: Infinity,
  });

/**
 * Visor reading `text` aloud in `voice`, or else the chosen one; the server makes each wording once
 * per voice and keeps it, so a switch never replays the other voice.
 */
export const useSpokenClip = (text: string, voice?: VoiceId) => {
  const chosen = useSpeechReady()?.voice;
  const speaker = voice ?? chosen;

  return useQuery({
    queryKey: ['spoken', speaker, text],
    queryFn: () => call(speech.speak.$post({ json: { text, voice: speaker } })),
    staleTime: Infinity,
    retry: false,
  });
};
