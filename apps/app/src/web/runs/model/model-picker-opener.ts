import { createContext, type RefObject, useContext, useEffect, useRef } from 'react';

/** Opens the picker, and says whether it could: a disabled one stays shut. */
type Open = () => boolean;

type Opener = RefObject<Open | undefined>;

const OpenerContext = createContext<Opener | undefined>(undefined);

/**
 * Lets a composer open the model picker in its own status line, like when its model can't run.
 * Each composer has its own, so a side chat's picker never answers the main one.
 */
export const ModelPickerOpener = OpenerContext.Provider;

export const useModelPickerOpener = () => useRef<Open>(undefined);

/** Opens the picker of the composer this sits in, if it can. */
export const useOpenModelPicker = () => {
  const openerRef = useContext(OpenerContext);

  return () => openerRef?.current?.() ?? false;
};

/** Offers `open` to the composer this picker sits in. */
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
