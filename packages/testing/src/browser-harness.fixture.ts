// A page for browser.browser.ts, which tests the browser test harness itself: it lists what an
// EventSource streams to it, and moves its address when asked.
const root = document.getElementById('root');
const list = document.createElement('ul');
const events = new EventSource('/api/events');

events.addEventListener('message', (event) => {
  const item = document.createElement('li');

  item.textContent = String(event.data);
  list.append(item);
});
root?.append(list);
Object.assign(window, { moveTo: (path: string) => history.pushState(null, '', path) });
