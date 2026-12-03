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
