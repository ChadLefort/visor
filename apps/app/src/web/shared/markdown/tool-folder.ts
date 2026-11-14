import { createContext } from 'react';

/** The folder a conversation's tools work in, which their file paths are relative to. */
export const ToolFolder = createContext<string | undefined>(undefined);
