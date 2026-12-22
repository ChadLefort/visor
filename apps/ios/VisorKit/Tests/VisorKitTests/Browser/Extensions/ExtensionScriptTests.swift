import JavaScriptCore
import Testing

@testable import VisorKit

struct ExtensionScriptTests {
  private static let browser = """
    const heard = [];
    const event = () => {
      const listeners = [];
      return {
        addListener: (listener) => listeners.push(listener), hasListeners: () => listeners.length > 0,
        dispatch: (...args) => listeners.forEach((listener) => listener(...args)),
      };
    };
    const pages = { 10: 'https://shop.test/a', 11: 'https://www.shop.test:8080/b', 20: 'https://secret.test/' };
    const panes = [
      { id: 2, incognito: true, tabs: [20], active: 20 }, { id: 1, incognito: false, tabs: [10, 11], active: 11 },
    ];
    const onMessage = event();
    var self = globalThis;
    var location = { protocol: 'chrome-extension:' };
    var setTimeout = (run) => { Promise.resolve().then(run); };
    var console = { warn() {}, debug: (...words) => heard.push(words.join(' ')) };
    var seesPrivate = false;
    var chrome = {
      runtime: {
        id: 'ext', onMessageExternal: onMessage,
        sendMessage: async (to, { op, args }) => {
          heard.push([op, args]);
          if (op === 'windows') return { value: panes };
          return op === 'remove' ? { error: 'No tab with id: 99.' } : { value: undefined };
        },
      },
      extension: { isAllowedIncognitoAccess: async () => seesPrivate },
      tabs: {
        get: async (id) => {
          if (!pages[id] || (id === 20 && !seesPrivate)) throw new Error(`No tab with id: ${id}.`);
          return { id, url: pages[id], active: false, windowId: -1 };
        },
        getCurrent: async () => undefined, query: async () => [], remove: async () => {},
        onUpdated: event(), onActivated: event(),
      },
      windows: { getAll: async () => [], get: async () => {}, onFocusChanged: event() },
    };
    """

  private func answer(_ script: String, setup: String = "") throws -> String? {
    let context = try #require(JSContext())
    var problem: String?

    context.exceptionHandler = { _, error in problem = error?.toString() }
    context.evaluateScript(Self.browser + setup)
    context.evaluateScript(ExtensionScript.tabs)
    context.evaluateScript(
      "var out; (async () => (\(script)))().then((it) => { out = JSON.stringify(it) }, (it) => { out = String(it) })")

    #expect(problem == nil)

    return context.evaluateScript("out")?.toString()
  }

  @Test func theActiveTabIsTheOneInThePaneUsedLast() throws {
    let query = "(await chrome.tabs.query({ active: true, currentWindow: true })).map((tab) => [tab.id, tab.windowId])"

    #expect(try answer(query) == "[[11,1]]")
    #expect(try answer(query, setup: "seesPrivate = true;") == "[[20,2]]")
  }

  @Test func anExtensionKeptOutOfTicketChatsNeverHearsOfThem() throws {
    #expect(try answer("(await chrome.tabs.query({})).map((tab) => tab.id)") == "[10,11]")
    #expect(try answer("(await chrome.windows.getAll()).map((window) => window.id)") == "[1]")
    #expect(
      try answer(
        """
        new Promise((done) => {
          chrome.tabs.onActivated.addListener((at) => {
            heard.push(['shown', at.tabId]);
            if (at.tabId === 10) done(heard.filter(([name]) => name === 'shown'));
          });
          const shows = (tab, incognito, from) =>
            onMessage.dispatch({ event: 'tabs.onActivated', tab, window: 1, incognito }, { id: from });
          shows(11, false, 'stranger');
          shows(20, true, '\(ExtensionScript.helperID)');
          shows(10, false, '\(ExtensionScript.helperID)');
        })
        """) == #"[["shown",10]]"#)
  }

  @Test func addressesMatchChromesPatterns() throws {
    for (pattern, tabs) in [
      ("*://*.shop.test/*", "[10,11]"), ("https://shop.test/*", "[10]"), ("<all_urls>", "[10,11]"),
      ("http://*/*", "[]"),
    ] {
      #expect(try answer("(await chrome.tabs.query({ url: '\(pattern)' })).map((tab) => tab.id)") == tabs)
    }
  }

  @Test func whatVisorRefusesReachesTheExtension() throws {
    #expect(try answer("chrome.tabs.remove(99)") == "Error: No tab with id: 99.")
  }
}
