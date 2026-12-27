import { createContext, useContext, useEffect, useRef } from 'react';
import type { RefObject } from 'react';

type Open = () => boolean;

type Opener = RefObject<Open | undefined>;

const OpenerContext = createContext<Opener | undefined>(undefined);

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
