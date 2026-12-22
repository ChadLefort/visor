import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DICTATION } from '@visor/shared/speech/dictation';
import type { DictationModelId } from '@visor/shared/speech/dictation';
import type { SpeechStatus, VoiceId } from '@visor/shared/speech/speech';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { SpeechApp } from '~/server/speech/route';
import { useDashboardPart } from '~/web/data/dashboard';
import { refreshDashboard } from '~/web/data/update-dashboard';

const speech = hc<SpeechApp>('/api').speech;

export const useSpeechReady = () => useDashboardPart((dashboard) => dashboard.speech).data;

const SPEECH_KEY = ['speech'] as const;

const voiceClipKey = (id: string) => ['voice-clip', id] as const;

const spokenKey = (speaker: VoiceId | undefined, text: string) =>
  ['spoken', speaker, text] as const;

export const useSpeech = () =>
  useQuery({
    queryKey: SPEECH_KEY,
    queryFn: ({ signal }) => call(speech.$get(undefined, { init: { signal } })),
    refetchInterval: (query) =>
      query.state.data?.dictation.installing.length ? DICTATION.installPollMs : false,
  });

export const useSaveDictation = () => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: (model: DictationModelId) => call(speech.dictation.$post({ json: { model } })),
    onSuccess: ({ model }) =>
      client.setQueryData<SpeechStatus>(
        SPEECH_KEY,
        (status) => status && { ...status, dictation: { ...status.dictation, model } },
      ),
    onSettled: () => refreshDashboard(client),
  });
};

export const useDownloadDictation = () => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: (model: DictationModelId) =>
      call(speech.dictation.install.$post({ json: { model } })),
    onSuccess: (status) => client.setQueryData(SPEECH_KEY, status),
    onSettled: () => refreshDashboard(client),
  });
};

export const useSaveListen = () => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: (enabled: boolean) => call(speech.listen.$post({ json: { enabled } })),
    onSettled: () => refreshDashboard(client),
  });
};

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
    queryKey: voiceClipKey(id),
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
    queryKey: spokenKey(speaker, text),
    queryFn: () => call(speech.speak.$post({ json: { text, voice: speaker } })),
    staleTime: Infinity,
    retry: false,
  });
};
