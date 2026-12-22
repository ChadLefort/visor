import Foundation
import Testing

@testable import VisorKit

struct BrowserRelayLockTests {
  private static let site = "https://example.test/login"
  private static let vault = "chrome-extension://nngceckbapebfimnlniiiahkandclblb/popup/index.html"
  private static let attach: [String: JSONValue] = [
    "autoAttach": .bool(true), "waitForDebuggerOnStart": .bool(false), "flatten": .bool(true),
  ]

  private var lock = BrowserRelayLock()

  private static func attached(_ session: String, _ type: String, _ url: String) -> Data {
    Data(#"{"sessionId":"\#(session)","targetInfo":{"targetId":"t","type":"\#(type)","url":"\#(url)"}}"#.utf8)
  }

  @Test(arguments: [
    "Target.attachToTarget", "Target.getTargets", "Target.createTarget", "Target.setDiscoverTargets",
    "Target.sendMessageToTarget", "Runtime.enable", "Storage.getCookies", "Extensions.getStorageItems",
  ])
  mutating func refusesAMethodTheServerNeverUses(_ method: String) {
    #expect(throws: BrowserRelayLock.Refusal.method) { try lock.check(method, [:], frame: nil, at: Self.site) }
  }

  @Test(arguments: [
    vault, "CHROME-EXTENSION://abc/x.html", "devtools://devtools/bundled/devtools_app.html", "chrome://extensions",
    "view-source:chrome-extension://abc/x.html", "blob:chrome-extension://abc/1", "javascript:alert(1)", "",
  ])
  mutating func opensNothingButPages(_ address: String) {
    #expect(throws: BrowserRelayLock.Refusal.address) {
      try lock.check("Page.navigate", ["url": .string(address)], frame: nil, at: Self.site)
    }
  }

  @Test(arguments: ["https://example.test", "http://localhost:3000/a", "file:///tmp/a.html", "about:blank"])
  mutating func opensPagesAndFiles(_ address: String) throws {
    try lock.check("Page.navigate", ["url": .string(address)], frame: nil, at: Self.site)
  }

  @Test(arguments: [vault, "blob:\(vault)", "devtools://devtools/bundled/devtools_app.html", "chrome://version"])
  mutating func readsNothingOnceThePageIsAnExtensions(_ address: String) throws {
    #expect(throws: BrowserRelayLock.Refusal.page) {
      try lock.check("Runtime.evaluate", ["expression": .string("1")], frame: nil, at: address)
    }
    #expect(throws: BrowserRelayLock.Refusal.page) {
      try lock.check("Page.captureScreenshot", [:], frame: nil, at: address)
    }
    try lock.check("Page.navigate", ["url": .string(Self.site)], frame: nil, at: address)
  }

  @Test mutating func runsCodeOnlyInThePageOrAWorldItMade() throws {
    let inWorld: [String: JSONValue] = ["expression": .string("1"), "contextId": .number(4)]

    try lock.check("Runtime.evaluate", ["expression": .string("1")], frame: nil, at: Self.site)
    #expect(throws: BrowserRelayLock.Refusal.world) {
      try lock.check("Runtime.evaluate", inWorld, frame: nil, at: Self.site)
    }

    lock.answered("Page.createIsolatedWorld", frame: nil, with: Data(#"{"executionContextId":4}"#.utf8))
    try lock.check("Runtime.evaluate", inWorld, frame: nil, at: Self.site)
    try lock.check("Runtime.callFunctionOn", ["executionContextId": .number(4)], frame: nil, at: Self.site + "#next")

    #expect(throws: BrowserRelayLock.Refusal.world) {
      try lock.check("Runtime.callFunctionOn", ["executionContextId": .number(3)], frame: nil, at: Self.site)
    }
    #expect(throws: BrowserRelayLock.Refusal.world) {
      try lock.check("Runtime.evaluate", ["uniqueContextId": .string("1.2")], frame: nil, at: Self.site)
    }
    #expect(throws: BrowserRelayLock.Refusal.world) {
      try lock.check("Runtime.evaluate", inWorld, frame: nil, at: "https://other.test/")
    }
  }

  @Test mutating func handsOverAPagesFramesAndNothingElse() throws {
    #expect(lock.passes("Target.attachedToTarget", Self.attached("early", "iframe", Self.site)) == .withhold)

    try lock.check("Target.setAutoAttach", Self.attach, frame: nil, at: Self.site)

    #expect(lock.passes("Target.attachedToTarget", Self.attached("ad", "iframe", "https://ads.test/")) == .forward)
    #expect(lock.passes("Target.attachedToTarget", Self.attached("menu", "iframe", Self.vault)) == .detach("menu"))
    #expect(
      lock.passes("Target.attachedToTarget", Self.attached("worker", "service_worker", Self.site))
        == .detach("worker"))

    try lock.check("Runtime.evaluate", [:], frame: "ad", at: "https://ads.test/")

    for session in ["menu", "worker", "early", "made-up"] {
      #expect(throws: BrowserRelayLock.Refusal.session) {
        try lock.check("Runtime.evaluate", [:], frame: session, at: Self.site)
      }
    }
  }

  @Test(arguments: [
    ("Overlay.inspectNodeRequested", BrowserRelayLock.Passage.forward), ("DOM.documentUpdated", .forward),
    ("Runtime.bindingCalled", .withhold), ("Runtime.executionContextCreated", .withhold),
    ("Target.detachedFromTarget", .withhold), ("Target.targetCreated", .withhold),
  ])
  mutating func tellsTheServerOnlyWhatItListensTo(_ event: String, _ passage: BrowserRelayLock.Passage) {
    #expect(lock.passes(event, Data("{}".utf8)) == passage)
  }

  @Test mutating func aFrameThatBecomesAnExtensionsIsShutOff() throws {
    try lock.check("Target.setAutoAttach", Self.attach, frame: nil, at: Self.site)
    #expect(lock.passes("Target.attachedToTarget", Self.attached("menu", "iframe", "about:blank")) == .forward)

    #expect(throws: BrowserRelayLock.Refusal.page) {
      try lock.check("Runtime.evaluate", [:], frame: "menu", at: Self.vault)
    }
  }

  @Test mutating func aClosedFrameCannotBeUsedAgain() throws {
    try lock.check("Target.setAutoAttach", Self.attach, frame: nil, at: Self.site)
    _ = lock.passes("Target.attachedToTarget", Self.attached("ad", "iframe", "https://ads.test/"))

    _ = lock.passes("Target.detachedFromTarget", Data(#"{"sessionId":"ad"}"#.utf8))
    #expect(throws: BrowserRelayLock.Refusal.session) {
      try lock.check("Runtime.evaluate", [:], frame: "ad", at: "https://ads.test/")
    }
  }

  @Test(arguments: [
    ["waitForDebuggerOnStart": JSONValue.bool(true)], ["flatten": .bool(false)], ["filter": .array([])],
  ])
  mutating func attachesOnlyTheWayTheServerDoes(_ change: [String: JSONValue]) {
    #expect(throws: BrowserRelayLock.Refusal.attachment) {
      try lock.check("Target.setAutoAttach", Self.attach.merging(change) { $1 }, frame: nil, at: Self.site)
    }
  }
}
