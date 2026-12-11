import { useEffect, useRef, useState } from 'react';
import { mergeProps, useFocusRing, useHover } from 'react-aria';

export const useTodoTip = (whenCut = false, active = false) => {
  const nodeRef = useRef<HTMLElement | null>(null);
  const [cut, setCut] = useState(false);

  const { hoverProps, isHovered } = useHover({});
  const { focusProps, isFocusVisible } = useFocusRing({ within: true });
  const wantsTip = isHovered || isFocusVisible || active;

  useEffect(() => {
    if (!wantsTip || !whenCut) return;

    const element = nodeRef.current;

    if (element) setCut(element.scrollWidth > element.clientWidth);
  }, [wantsTip, whenCut]);

  const attach = (element: HTMLElement | null) => {
    nodeRef.current = element;
  };

  return {
    attach,
    node: nodeRef,
    props: mergeProps(hoverProps, focusProps),
    cut,
    shown: wantsTip && (!whenCut || cut),
  };
};
