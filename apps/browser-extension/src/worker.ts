import { createWorker } from './background/worker';

if (typeof chrome !== 'undefined' && chrome.runtime?.id) createWorker(chrome).register();
