import { createStore, useStore } from 'zustand';

export const nowPlaying = createStore<{ audio?: HTMLAudioElement; talking: boolean }>()(() => ({
  talking: false,
}));

export const useTalking = () => useStore(nowPlaying, (state) => state.talking);

export const hush = () => nowPlaying.getState().audio?.pause();

export const stoppedTalking = (audio: HTMLAudioElement | null) => {
  if (nowPlaying.getState().audio === audio) nowPlaying.setState({ talking: false });
};
