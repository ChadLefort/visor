import { type ComponentType, use } from 'react';

type Preloadable<Props> = ComponentType<Props> & { preload: () => Promise<ComponentType<Props>> };

/**
 * A component whose code loads the first time it renders, or sooner through `preload`, from a
 * route's loader or on hover. Until then it suspends; once the code is here it renders straight
 * away. `lazy` suspends on its first render even with the code already loaded, which flashes its
 * fallback for a frame.
 */
export const preloadable = <Props extends object>(
  load: () => Promise<ComponentType<Props>>,
): Preloadable<Props> => {
  let loading: Promise<ComponentType<Props>> | undefined;

  const preload = () => {
    if (loading) return loading;

    const tracked = load().then(
      (component) => {
        // React reads a promise's `status` and `value`, so this one renders without suspending.
        Object.assign(tracked, { status: 'fulfilled', value: component });

        return component;
      },
      (error: unknown) => {
        // A failed load can be tried again, by the next render or preload.
        loading = undefined;

        throw error;
      },
    );

    loading = tracked;

    return tracked;
  };

  // `use` on every render, as React requires: once the code is here it returns at once.
  const Component = (props: Props) => {
    const Loaded = use(preload());

    return <Loaded {...props} />;
  };

  return Object.assign(Component, { preload });
};
