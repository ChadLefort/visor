import { createContext, useContext } from 'react';

export const BottomSheetReadyContext = createContext(false);

export const useBottomSheetReady = () => useContext(BottomSheetReadyContext);
