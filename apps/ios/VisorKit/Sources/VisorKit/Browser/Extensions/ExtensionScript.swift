import Foundation

// oxlint-disable-next-line visor/comments -- Chromium keeps tabs and windows in its own browser windows, which panes don't have
/// Answers the tabs and windows an extension asks for with Visor's panes. Only which tabs there are, which one is shown
/// and which pane they are in comes from Visor: Chromium fills in every tab, so it still decides what each extension
/// may know about it.
public enum ExtensionScript {
  public static let binding = "visorBridge"

  // oxlint-disable-next-line visor/comments -- Chromium names an unpacked extension after its folder unless its manifest has a key
  /// Its key gives Visor's own extension this id in every copy of Visor. Only the public half is needed for that.
  public static let helperID = "acaeaahckdcdmdmedfjeocahbifbijfn"

  public static let helperManifest = """
    {
      "key": "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAq8ibdV4NS0As1SesyjC3/Ew0qjidEf+MroAzGy8sPa0ywEe92iAoj+nEcYf5VMiYkJtK/EnN8aRwOF2wrZbvOZzPw9aTmfey/opYAZribuGrBL5LT+rzPXuwlyadKpPw9tIapT+H+ZkMRoIzlsTbHhaDoxFKj3I1l6/8ljhMaSArPpwA/Rb0LQD8gz3pnoEUYEZxwA4cSLuy8Z3flcFJovwZ4pmPPtxDnjW/pr6LA/3P3T5QhrX+8gwgt9bbUqJdNyKkK/s2jcYBY+CYMKaSU92svQfXZX/PFT+VoyNFhdWgzRgUMETBDph09zLW/Vb45ExqoIv7lcpJA+Lz2ccuyQIDAQAB",
      "manifest_version": 3,
      "name": "Visor",
      "version": "1",
      "permissions": ["debugger", "tabs", "management"],
      "externally_connectable": { "ids": ["*"] }
    }
    """

  // oxlint-disable-next-line visor/comments -- Chromium only lets an extension message another extension
  /// Runs in a page of Visor's own extension, which other extensions can message and which can message them.
  public static let helper = """
    (() => {
      const say = (kind, body) => \(binding)(JSON.stringify({ kind, ...body }));
      const waiting = new Map();
      let count = 0;

      chrome.runtime.onMessageExternal.addListener((ask, sender, reply) => {
        waiting.set(++count, reply);
        say('ask', { id: count, from: sender.id, op: ask.op, args: ask.args ?? {} });
        return true;
      });

      for (const name of ['onInstalled', 'onUninstalled', 'onEnabled', 'onDisabled']) {
        chrome.management[name].addListener(() => say('changed'));
      }

      self.visor = {
        answer(id, reply) {
          waiting.get(id)?.(reply);
          waiting.delete(id);
        },
        tell(extensions, message) {
          for (const id of extensions) chrome.runtime.sendMessage(id, message, () => void chrome.runtime.lastError);
        },
        turnsOn(extension) {
          return new Promise((done) => {
            const heard = ({ id }) => {
              if (id !== extension) return;
              chrome.management.onEnabled.removeListener(heard);
              done(true);
            };
            chrome.management.onEnabled.addListener(heard);
          });
        },
        async tabs() {
          const targets = await chrome.debugger.getTargets();
          return Object.fromEntries(targets.filter((at) => at.tabId !== undefined).map((at) => [at.id, at.tabId]));
        },
      };
      return true;
    })()
    """

  public static let tabs = #"""
    (() => {
      if (location.protocol !== 'chrome-extension:') return;
      const chrome = self.chrome;
      if (!chrome?.runtime?.id || !chrome.tabs || chrome.tabs.query.visor) return;

      const { tabs, windows, runtime, action, commands } = chrome;
      const helper = '\#(helperID)';
      const send = runtime.sendMessage.bind(runtime);
      const pause = (ms) => new Promise((done) => setTimeout(done, ms));

      const ask = async (op, args) => {
        for (let wait = 50; ; wait *= 2) {
          let reply;
          try {
            reply = await send(helper, { op, args });
          } catch (error) {
            // Chromium starts extensions before Visor's own page is there to answer.
            if (wait > 3000 || !error.message.includes('Receiving end does not exist')) throw error;
            await pause(wait);
            continue;
          }
          if (reply?.error) throw new Error(reply.error);
          return reply?.value;
        }
      };

      const own = {};
      const wrap = (on, name, answer) => {
        if (!on?.[name]) return;
        own[name] ??= on[name].bind(on);
        const wrapped = (...args) => {
          const heard = typeof args.at(-1) === 'function' ? args.pop() : null;
          const answered = Promise.resolve().then(() => answer(...args));
          if (!heard) return answered;
          answered.then(heard, (error) => {
            // Only a native call that fails sets lastError.
            own.get(-7, () => {
              void runtime.lastError;
              console.warn(String(error));
              heard();
            });
          });
        };
        wrapped.visor = true;
        wrapped.native = own[name];
        on[name] = wrapped;
      };

      const layout = async () => {
        const [all, seesPrivate] = await Promise.all([ask('windows'), chrome.extension.isAllowedIncognitoAccess()]);
        const open = all.filter((window) => seesPrivate || !window.incognito);
        const places = new Map();
        for (const window of open) {
          window.tabs.forEach((id, index) => {
            const active = id === window.active;
            places.set(id, { active, highlighted: active, selected: active, index, windowId: window.id });
          });
        }
        return { open, places };
      };
      const dress = (tab, places) => (tab && places.has(tab.id) ? { ...tab, ...places.get(tab.id) } : tab);
      const current = async (open, places) => {
        const page = await own.getCurrent().catch(() => null);
        return places.get(page?.id)?.windowId ?? open[0]?.id;
      };
      const front = async (id) => {
        if (id !== undefined && id !== null) return id;
        const { open, places } = await layout();
        const window = await current(open, places);
        return open.find((at) => at.id === window)?.active;
      };
      const found = async (id) => {
        const [tab, { places }] = await Promise.all([own.get(id), layout()]);
        return dress(tab, places);
      };

      const pattern = (text) => {
        const escaped = (part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
        const [, scheme, host, path] = /^([^:]+):\/\/([^/]*)(\/.*)$/.exec(text) ?? [];
        if (!scheme) return null;
        const hosts = host.startsWith('*.') ? `(?:[^/]*\\.)?${escaped(host.slice(2))}` : host === '*' ? '[^/]*' : escaped(host);
        return new RegExp(`^${scheme === '*' ? 'https?' : escaped(scheme)}://${hosts}${/:/.test(host) ? '' : '(?::\\d+)?'}${escaped(path)}$`);
      };
      const matches = (url, texts) =>
        [texts].flat().some((text) => (text === '<all_urls>' ? /^(https?|file|ftp):/ : pattern(text))?.test(url));

      wrap(tabs, 'get', found);
      wrap(tabs, 'getCurrent', async () => {
        const [tab, { places }] = await Promise.all([own.getCurrent(), layout()]);
        return places.has(tab?.id) ? dress(tab, places) : undefined;
      });
      wrap(tabs, 'query', async (query = {}) => {
        const { open, places } = await layout();
        const here = await current(open, places);
        const shown = query.active ?? query.highlighted;
        const wanted = [...places].filter(
          ([, at]) =>
            (shown === undefined || at.active === shown) &&
            (query.currentWindow === undefined || (at.windowId === here) === query.currentWindow) &&
            (query.lastFocusedWindow === undefined || (at.windowId === open[0]?.id) === query.lastFocusedWindow) &&
            (query.windowId === undefined || at.windowId === (query.windowId < 0 ? here : query.windowId)) &&
            (query.index === undefined || at.index === query.index),
        );
        const filled = await Promise.all(wanted.map(([id]) => own.get(id).catch(() => null)));
        return filled.filter(Boolean).map((tab) => dress(tab, places)).filter(
          (tab) =>
            (query.url === undefined || (tab.url && matches(tab.url, query.url))) &&
            (query.title === undefined || tab.title === query.title) &&
            (query.muted === undefined || tab.mutedInfo?.muted === query.muted) &&
            (query.windowType === undefined || query.windowType === 'normal') &&
            ['status', 'pinned', 'audible', 'discarded', 'autoDiscardable', 'groupId'].every(
              (key) => query[key] === undefined || tab[key] === query[key],
            ),
        );
      });

      const create = async ({ url, windowId, active, selected } = {}) => {
        const address = url === undefined ? undefined : new URL(url, runtime.getURL('')).href;
        return ask('create', { url: address, window: windowId < 0 ? undefined : windowId, active: active ?? selected ?? true });
      };
      wrap(tabs, 'create', async (options) => found(await create(options)));
      wrap(tabs, 'duplicate', async (id) => found(await create({ url: (await own.get(id)).url })));
      wrap(tabs, 'remove', async (ids) => void (await ask('remove', { tabs: [ids].flat() })));
      wrap(tabs, 'update', async (...args) => {
        const { active, highlighted, selected, ...changes } = args.pop();
        const id = await front(args[0]);
        if (active || highlighted || selected) await ask('select', { tab: id });
        if (Object.keys(changes).length) await own.update(id, changes);
        return found(id);
      });
      for (const name of ['reload', 'getZoom', 'setZoom', 'goBack', 'goForward', 'detectLanguage']) {
        wrap(tabs, name, async (...args) => {
          const given = name === 'setZoom' ? args.length > 1 : typeof args[0] !== 'object';
          return own[name](await front(given ? args.shift() : undefined), ...args);
        });
      }
      // Chromium's own ends the app in a page without a browser window.
      wrap(tabs, 'discard', async (id) => (id === undefined ? undefined : found(id)));
      wrap(tabs, 'captureVisibleTab', async (...args) => {
        const { format = 'jpeg', quality = 92 } = args.find((arg) => typeof arg === 'object' && arg) ?? {};
        if (!(await chrome.permissions.contains({ origins: ['<all_urls>'] }))) {
          throw new Error("Either the '<all_urls>' or 'activeTab' permission is required.");
        }
        const window = typeof args[0] === 'number' && args[0] >= 0 ? args[0] : undefined;
        return ask('capture', { window, format, quality });
      });

      const windowed = async (choose, options) => {
        const { open, places } = await layout();
        const all = options?.populate ? await tabs.query({}) : [];
        const dressed = (at) => ({
          id: at.id, focused: at === open[0], incognito: at.incognito, type: 'normal', state: 'normal',
          alwaysOnTop: false, top: 0, left: 0, width: at.width, height: at.height,
          ...(options?.populate ? { tabs: all.filter((tab) => tab.windowId === at.id) } : {}),
        });
        return choose(open.map(dressed), await current(open, places));
      };
      const windowNamed = (id, options) =>
        windowed((all, here) => {
          const match = all.find((window) => window.id === (id < 0 ? here : id));
          if (!match) throw new Error(`No window with id: ${id}.`);
          return match;
        }, options);
      wrap(windows, 'getAll', (options) => windowed((all) => all, options));
      wrap(windows, 'getLastFocused', (options) => windowed((all) => all[0], options));
      wrap(windows, 'getCurrent', (options) => windowed((all, here) => all.find((at) => at.id === here), options));
      wrap(windows, 'get', windowNamed);
      wrap(windows, 'update', async (id, changes) => {
        if (changes?.focused) await ask('focus', { window: id });
        return windowNamed(id);
      });
      wrap(windows, 'create', async (options = {}) => {
        const [first, ...others] = [options.url ?? []].flat();
        const tab = await found(await create({ url: first }));
        for (const url of others) await create({ url, windowId: tab.windowId, active: false });
        return windowNamed(tab.windowId, { populate: true });
      });

      wrap(runtime, 'openOptionsPage', async () => {
        const { options_ui: options, options_page: page } = runtime.getManifest();
        await create({ url: options?.page ?? page });
      });
      wrap(action, 'openPopup', async () => void (await ask('popup', { page: await action.getPopup({}) })));

      const events = {
        'tabs.onCreated': async ({ tab }) => tabs.onCreated.dispatch(await found(tab)),
        'tabs.onUpdated': async ({ tab: id, status, url, title }) => {
          const tab = await found(id);
          const changes = {
            ...(status ? { status } : {}),
            ...(url && tab.url ? { url: tab.url } : {}),
            ...(title && tab.title ? { title: tab.title } : {}),
          };
          if (Object.keys(changes).length) tabs.onUpdated.dispatch(id, changes, tab);
        },
        'tabs.onActivated': ({ tab, window }) => tabs.onActivated.dispatch({ tabId: tab, windowId: window }),
        'tabs.onRemoved': ({ tab, window, closing }) =>
          tabs.onRemoved.dispatch(tab, { windowId: window, isWindowClosing: closing }),
        'windows.onCreated': async ({ window }) => windows.onCreated.dispatch(await windowNamed(window)),
        'windows.onRemoved': ({ window }) => windows.onRemoved.dispatch(window),
        'windows.onFocusChanged': ({ window }) => windows.onFocusChanged.dispatch(window),
        'action.onClicked': async ({ tab }) => {
          const page = await action.getPopup({ tabId: tab });
          if (page) await ask('popup', { page });
          else action.onClicked.dispatch(await found(tab));
        },
        'commands.onCommand': async ({ command, tab }) => commands.onCommand.dispatch(command, await found(tab)),
      };
      const sources = { tabs, windows, action, commands };
      let told;
      const listens = () => {
        const names = Object.keys(events).filter((name) => {
          const [group, event] = name.split('.');
          return sources[group]?.[event]?.hasListeners();
        });
        if (names.join() === told) return;
        told = names.join();
        ask('listens', { events: names }).catch(() => {});
      };

      let turn = Promise.resolve();
      runtime.onMessageExternal.addListener((message, sender) => {
        if (sender.id !== helper) return;
        turn = turn.then(async () => {
          listens();
          if (!message.incognito || (await chrome.extension.isAllowedIncognitoAccess())) await events[message.event](message);
        }).catch((error) => console.debug('Visor', message.event, String(error)));
      });
      setTimeout(listens, 0);
    })();
    """#
}
