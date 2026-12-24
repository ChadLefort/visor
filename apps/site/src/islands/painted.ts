import type { ClientDirective } from 'astro';

const painted: ClientDirective = (load) => {
  const observer = new PerformanceObserver((list) => {
    if (list.getEntriesByName('first-contentful-paint').length === 0) return;

    observer.disconnect();
    void load().then((hydrate) => hydrate());
  });

  observer.observe({ type: 'paint', buffered: true });
};

export default painted;
