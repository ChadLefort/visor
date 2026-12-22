import AppKit
import VisorKit
import os

// oxlint-disable-next-line visor/comments -- Chromium keeps which extensions there are and which are on, so nothing here saves that
/// Lets Chrome extensions work in panes: they ask Visor which tabs there are, and Visor tells them what happens.
@Observable
final class ExtensionBridge {
  static let shared = ExtensionBridge()

  private struct Ask {
    let id: Int
    let from: String
    let name: String
    let args: [String: Any]

    init?(_ data: Data) {
      guard let call = try? JSONSerialization.jsonObject(with: data) as? [String: Any], let id = call["id"] as? Int,
        let from = call["from"] as? String, let name = call["op"] as? String
      else { return nil }

      self.id = id
      self.from = from
      self.name = name
      args = call["args"] as? [String: Any] ?? [:]
    }
  }

  static let support = URL.applicationSupportDirectory
    .appending(path: Bundle.main.bundleIdentifier ?? "com.visor.ios.mac", directoryHint: .isDirectory)
    .appending(path: "browser-extensions", directoryHint: .isDirectory)
  static let helperFolder = "visor"

  private(set) var installed: [InstalledExtension] = []
  // oxlint-disable-next-line visor/comments -- Chromium keeps this choice too, but tells it only to the extension itself
  var inTicketChats: Set<String> = []
  @ObservationIgnored private let pipe = ExtensionPipe.shared
  @ObservationIgnored private var workers: ExtensionWorkers?
  @ObservationIgnored private var helper: ExtensionPage?
  @ObservationIgnored private var starting: Task<Void, any Error>?
  @ObservationIgnored private var listening: [String: Set<String>] = [:]
  @ObservationIgnored private let anchors = NSHashTable<ExtensionAnchorView>.weakObjects()

  private init() {}

  private var windows: ExtensionWindows { .shared }

  // oxlint-disable-next-line visor/comments -- Chromium reads the pipe as soon as it starts, before its extensions run
  /// Call before Chromium starts, so no extension's worker runs without Visor's answers.
  func listen() {
    guard pipe.isReserved else { return }

    let workers = ExtensionWorkers(on: pipe)

    self.workers = workers
    pipe.listen()
    workers.follow()
  }

  func start() {
    starting = Task {
      do {
        guard pipe.isReserved else { throw CDPError.unavailable }

        try await begin()
      } catch {
        Log.browser.error("Extensions didn't start: \(error, privacy: .public)")
        throw error
      }
    }
  }

  func ready() async throws {
    guard CEFRuntime.shared.ensureStarted(), let starting else { throw CDPError.unavailable }

    try await starting.value
  }

  private func writeHelper() throws -> URL {
    let folder = Self.support.appending(path: Self.helperFolder, directoryHint: .isDirectory)

    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    try Data(ExtensionScript.helperManifest.utf8).write(to: folder.appending(path: "manifest.json"), options: .atomic)

    return folder
  }

  private func begin() async throws {
    try await pipe.send("Extensions.loadUnpacked", ["path": try writeHelper().path, "enableInIncognito": true])

    let helper = try await ExtensionPage.open("chrome-extension://\(ExtensionScript.helperID)/manifest.json")

    try await helper.listen(to: ExtensionScript.binding) { [weak self] in self?.heard($0) }
    _ = try await helper.run(ExtensionScript.helper)
    self.helper = helper
    await refresh()
    Task { await follow() }
  }

  func chromiumVersion() async throws -> String {
    try await ready()

    guard let product = try await pipe.send("Browser.getVersion")["product"] as? String,
      let version = product.split(separator: "/").last
    else { throw CDPError.invalidReply }

    return String(version)
  }

  func has(_ id: String) -> Bool { installed.contains { $0.id == id } }

  func turn(_ id: String, on: Bool) async throws {
    guard let item = installed.first(where: { $0.id == id }), item.isOn != on else { return }

    guard let helper else { throw CDPError.unavailable }

    _ = try await helper.run("chrome.management.setEnabled('\(id)', \(on)).then(() => true)")
    await refresh()

    if on { keepLater(id) }
  }

  func remove(_ id: String) async throws {
    guard has(id) else { return }

    try await pipe.send("Extensions.uninstall", ["id": id])
    inTicketChats.remove(id)
    await refresh()
  }

  func add(_ folder: URL, inTicketChats allowed: Bool) async throws {
    let reply = try await pipe.send(
      "Extensions.loadUnpacked", ["path": folder.path, "enableInIncognito": allowed])

    guard let id = reply["id"] as? String else { throw CDPError.invalidReply }

    if allowed { inTicketChats.insert(id) } else { inTicketChats.remove(id) }

    await refresh()
    keepLater(id)
  }

  private func keepLater(_ id: String) {
    Task {
      do {
        try await keep(id)
      } catch {
        Log.browser.error("\(id, privacy: .public) has to be added again at the next start: \(error, privacy: .public)")
      }
    }
  }

  // oxlint-disable-next-line visor/comments -- Chromium forgets what DevTools loaded at the next start, but keeps an extension that reloads itself
  /// Reloading once makes Chromium keep an extension for good. It waits until the extension has set itself up and
  /// nothing of it runs, so the reload cuts nothing short.
  private func keep(_ id: String) async throws {
    guard let helper else { throw CDPError.unavailable }

    let origin = "chrome-extension://\(id)/"
    let giveUp = ContinuousClock.now + .seconds(60)

    repeat {
      try await Task.sleep(for: .seconds(5))
    } while try await isRunning(origin) && ContinuousClock.now < giveUp

    guard installed.contains(where: { $0.id == id && $0.isOn }) else { return }

    let page = try await ExtensionPage.open("\(origin)manifest.json")

    defer { page.close() }

    helper.post("self.reloaded = visor.turnsOn('\(id)')")
    page.post("chrome.runtime.reload()")
    _ = try await helper.run("reloaded")
  }

  private func isRunning(_ origin: String) async throws -> Bool {
    let targets = try await pipe.send("Target.getTargets")["targetInfos"] as? [[String: Any]]

    return targets?.contains { ($0["url"] as? String)?.hasPrefix(origin) == true } ?? false
  }

  func prepare(_ tab: CEFDevToolsClient) async {
    guard pipe.isReserved else { return }

    do {
      let session = try await tab.openSession { [weak self, weak tab] message in
        if let tab, let frame = Self.frame(message) { self?.answer(in: tab, session: frame) }
      }

      answer(in: tab, session: session)
    } catch {
      Log.browser.error("A tab can't answer extensions' pages: \(error, privacy: .public)")
    }
  }

  private func answer(in tab: CEFDevToolsClient, session: String) {
    tab.post("Page.enable", [:], session: session)
    tab.post("Page.addScriptToEvaluateOnNewDocument", ["source": ExtensionScript.tabs], session: session)

    if installed.contains(where: { $0.isOn && $0.manifest.opensInPages }) {
      tab.post(
        "Target.setAutoAttach",
        [
          "autoAttach": true, "waitForDebuggerOnStart": true, "flatten": true,
          "filter": [["type": "iframe", "exclude": false]],
        ], session: session)
    }

    tab.post("Runtime.runIfWaitingForDebugger", [:], session: session)
  }

  private static func frame(_ message: String) -> String? {
    guard message.contains("Target.attachedToTarget"),
      let sent = try? JSONSerialization.jsonObject(with: Data(message.utf8)) as? [String: Any],
      sent["method"] as? String == "Target.attachedToTarget"
    else { return nil }

    return (sent["params"] as? [String: Any])?["sessionId"] as? String
  }

  // MARK: - Buttons and shortcuts

  func buttons(in tab: BrowserTab) -> [InstalledExtension] {
    installed.filter { $0.isOn && $0.manifest.hasButton && $0.id != StoreExtension.ublock && sees($0.id, tab) }
  }

  func sees(_ id: String, _ tab: BrowserTab) -> Bool { !tab.isPrivate || inTicketChats.contains(id) }

  func add(_ anchor: ExtensionAnchorView) { anchors.add(anchor) }

  // oxlint-disable-next-line visor/comments -- SwiftUI keeps the old layout's views alive while the new ones appear
  // A bar that changes its layout has its old and new buttons for a moment, so there can be more than one.
  private func anchor(for button: String, in session: BrowserSession) -> NSView? {
    anchors.allObjects.first { $0.button == button && $0.session === session && $0.window != nil }
  }

  func press(_ item: InstalledExtension, in session: BrowserSession) {
    windows.use(session)

    if let popup = item.manifest.popup {
      show(item.page(popup), of: item, in: session)
    } else if let tab = session.shown, let number = windows.number(of: tab) {
      tell([item.id], ExtensionEvent(.clicked, tab: number, isPrivate: tab.isPrivate))
    }
  }

  private func show(_ page: String, of item: InstalledExtension, in session: BrowserSession) {
    guard let anchor = anchor(for: item.id, in: session) ?? anchor(for: ExtensionButtons.more, in: session) else {
      return
    }

    Task {
      do {
        try await ExtensionPopup.show(page, running: ExtensionScript.tabs, from: anchor)
      } catch {
        session.shown?.notice = "\(item.name) didn't open. \(error.localizedDescription)"
      }
    }
  }

  func takesKey(_ event: NSEvent) -> Bool {
    guard let typed = KeyChord(event), typed.held, let window = event.window, PaneWindows.shared.holdsPanes(window),
      window.attachedSheet == nil, let session = PaneStore.shared.shownBrowser, let tab = session.shown
    else { return false }

    // oxlint-disable-next-line visor/comments -- how Chrome reads suggested_key
    // Chrome names the key itself, so 9 with Shift is still 9.
    let key = typed.key.count == 1 ? event.characters(byApplyingModifiers: [])?.lowercased() : nil
    let chord = KeyChord(mod: typed.mod, ctrl: typed.ctrl, alt: typed.alt, shift: typed.shift, key: key ?? typed.key)

    for item in installed where item.isOn && sees(item.id, tab) {
      guard let shortcut = item.manifest.shortcuts.first(where: { $0.chord == chord }) else { continue }

      guard !Self.isTaken(chord), !Self.isTaken(typed) else { return false }

      if shortcut.pressesButton {
        press(item, in: session)
      } else if let number = windows.number(of: tab) {
        tell([item.id], ExtensionEvent(.command, tab: number, command: shortcut.command, isPrivate: tab.isPrivate))
      }

      return true
    }

    return false
  }

  static func isTaken(_ chord: KeyChord) -> Bool {
    let keys = Keyboard.shared.preferences.keys

    return PaneStore.browserKeys[chord] != nil
      || KeyMap.actions.contains { keys.sequences($0.id).contains { $0.first == chord } }
      || NSApp.mainMenu.map { holds(chord, in: $0) } == true
  }

  private static func holds(_ chord: KeyChord, in menu: NSMenu) -> Bool {
    menu.items.contains { item in
      if let submenu = item.submenu { return holds(chord, in: submenu) }

      let held = item.keyEquivalentModifierMask
      let key = item.keyEquivalent

      return !key.isEmpty && key.lowercased() == chord.key && held.contains(.command) == chord.mod
        && held.contains(.control) == chord.ctrl && held.contains(.option) == chord.alt
        && (held.contains(.shift) || key != key.lowercased()) == chord.shift
    }
  }

  // MARK: - What happens

  private func follow() async {
    var last = ExtensionLayout()

    for await (layout, waiting) in Observations({ (ExtensionWindows.shared.layout, ExtensionWindows.shared.unnumbered) }
    ) {
      let events = layout.events(since: last)

      last = layout
      for event in events { tell(listeners(to: event), event) }

      if !waiting.isEmpty { await numberTabs() }
    }
  }

  private func listeners(to event: ExtensionEvent) -> [String] {
    installed.filter { item in
      item.isOn && (listening[item.id]?.contains(event.event.rawValue) ?? item.manifest.hasWorker)
    }.map(\.id)
  }

  private func tell(_ extensions: [String], _ event: ExtensionEvent) {
    guard !extensions.isEmpty, let ids = Self.text(extensions), let data = try? JSONEncoder().encode(event) else {
      return
    }

    helper?.post("visor.tell(\(ids), \(String(decoding: data, as: UTF8.self)))")
  }

  private func numberTabs() async {
    let waiting = windows.unnumbered

    guard !waiting.isEmpty, let helper,
      let numbers = try? JSONDecoder().decode([String: Int].self, from: await helper.run("visor.tabs()"))
    else { return }

    for tab in waiting {
      guard let page = try? tab.ensureDevTools(),
        let target = try? await page.send("Target.getTargetInfo")["targetInfo"] as? [String: Any],
        let id = target["targetId"] as? String
      else { continue }

      if let number = numbers[id] {
        windows.number(tab, as: number)
      } else if let number = await Self.ownNumber(page) {
        windows.number(tab, as: number)
      }
    }
  }

  // oxlint-disable-next-line visor/comments -- chrome.debugger leaves out other extensions' pages
  /// A page of an extension isn't in the helper's list, but can say its own number.
  private static func ownNumber(_ page: CEFDevToolsClient) async -> Int? {
    let script = "(self.chrome?.tabs?.getCurrent?.native ?? chrome.tabs.getCurrent)().then((tab) => tab?.id)"
    let reply = try? await page.send(
      "Runtime.evaluate", params: ["expression": script, "awaitPromise": true, "returnByValue": true])

    return (reply?["result"] as? [String: Any])?["value"] as? Int
  }

  // MARK: - What extensions ask

  private func heard(_ data: Data) {
    guard let ask = Ask(data) else {
      Task { await refresh() }

      return
    }

    Task {
      var reply: [String: Any] = [:]

      do {
        reply["value"] = try await answer(ask)
      } catch {
        reply["error"] = error.localizedDescription
      }

      if let text = Self.text(reply) { helper?.post("visor.answer(\(ask.id), \(text))") }
    }
  }

  private func answer(_ ask: Ask) async throws -> Any? {
    let args = ask.args

    switch ask.name {
    case "windows":
      await numberTabs()

      return windows.layout.answer
    case "create":
      let tab = try windows.open(
        (args["url"] as? String).flatMap(URL.init(string:)), in: args["window"] as? Int,
        active: args["active"] as? Bool ?? true)

      return try await number(of: tab)
    case "select": try windows.select(try Self.number(args["tab"]))
    case "remove": try windows.close(args["tabs"] as? [Int] ?? [])
    case "focus": try windows.focus(try Self.number(args["window"]))
    case "capture":
      return try await capture(args["window"] as? Int, as: args["format"] as? String, quality: args["quality"] as? Int)
    case "popup":
      guard let item = installed.first(where: { $0.id == ask.from }), let page = args["page"] as? String else { break }

      show(item.page(page), of: item, in: try windows.session(nil))
    case "listens": listening[ask.from, default: []].formUnion(args["events"] as? [String] ?? [])
    default: throw CDPError.invalidReply
    }

    return nil
  }

  private func number(of tab: BrowserTab) async throws -> Int {
    for await number in Observations({ ExtensionWindows.shared.number(of: tab) }) {
      if let number { return number }
    }

    throw CDPError.unavailable
  }

  private func capture(_ window: Int?, as format: String?, quality: Int?) async throws -> String {
    guard let tab = try windows.session(window).shown else { throw CDPError.unavailable }

    let kind = format == "png" ? "png" : "jpeg"
    var options: [String: Any] = ["format": kind]

    if kind == "jpeg" { options["quality"] = quality }

    guard let image = try await tab.ensureDevTools().send("Page.captureScreenshot", params: options)["data"] as? String
    else { throw CDPError.invalidReply }

    return "data:image/\(kind);base64,\(image)"
  }

  private func refresh() async {
    guard let reply = try? await pipe.send("Extensions.getExtensions"),
      let listed = reply["extensions"] as? [[String: Any]]
    else { return }

    installed = listed.compactMap(InstalledExtension.init).filter { $0.id != ExtensionScript.helperID }
      .sorted { $0.name.localizedStandardCompare($1.name) == .orderedAscending }
  }

  private static func number(_ value: Any?) throws -> Int {
    guard let number = value as? Int else { throw CDPError.commandFailed("No tab with that id.") }

    return number
  }

  private static func text(_ value: Any) -> String? {
    (try? JSONSerialization.data(withJSONObject: value)).map { String(decoding: $0, as: UTF8.self) }
  }
}
