import { useState } from 'react';
import { mergeProps, useFocusRing, useHover } from 'react-aria';

/**
 * The app's tooltip for a part of a todo's row that isn't a control with a label of its own, on
 * hover or keyboard focus, as an icon button's is; touch has no hover, so it shows none there.
 * With `whenCut`, only while the text is cut short.
 */
export const useTodoTip = (whenCut = false) => {
  // The element in state, not a ref, so the tooltip can anchor to it during render.
  const [node, setNode] = useState<HTMLElement | null>(null);
  const [cut, setCut] = useState(false);
  const { hoverProps, isHovered } = useHover({});
  const { focusProps, isFocusVisible } = useFocusRing({ within: true });

  const attach = (element: HTMLElement | null) => {
    setNode(element);

    if (!element || !whenCut) return;

    const observer = new ResizeObserver(() => setCut(element.scrollWidth > element.clientWidth));

    observer.observe(element);

    return () => observer.disconnect();
  };

  return {
    attach,
    node,
    props: mergeProps(hoverProps, focusProps),
    cut,
    shown: (isHovered || isFocusVisible) && (!whenCut || cut),
  };
};
