import { createContext, useContext, useEffect, useRef } from 'react';
import type { RefObject } from 'react';

type Open = () => boolean;

type Opener = RefObject<Open | undefined>;

const OpenerContext = createContext<Opener | undefined>(undefined);

/**
 * Lets a composer open the model picker in its own status line, like when its model can't run.
 * Each composer has its own, so a side chat's picker never answers the main one.
 */
export const ModelPickerOpener = OpenerContext.Provider;

export const useModelPickerOpener = () => useRef<Open>(undefined);

export const useOfferModelPicker = (open: Open) => {
  const openerRef = useContext(OpenerContext);

  useEffect(() => {
    if (!openerRef) return;

    openerRef.current = open;

    return () => {
      if (openerRef.current === open) openerRef.current = undefined;
    };
  });
};
