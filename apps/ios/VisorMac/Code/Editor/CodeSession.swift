import AppKit
import SwiftUI
import VisorKit
import WebKit

@Observable
final class CodeSession {
  @ObservationIgnored private static var byPane: [PaneID: CodeSession] = [:]
  @ObservationIgnored private static var spare: CodeSession?
  @ObservationIgnored private static var nextSessionID = 0

  @ObservationIgnored let sessionLabel: String
  private(set) var directories = Resource<[CodeDirectory]>()
  private(set) var directory: CodeDirectory?
  private(set) var editor = EditorBridge(directory: "", menu: [])
  private(set) var opening: String?
  private(set) var pending: String?
  private(set) var files = Resource<FileTree>()
  private(set) var status: GitStatus?
  private(set) var visibleRows: [FileTree.Row] = []
  var browsing = FileTree.Browsing()
  @ObservationIgnored private var restore: String?
  @ObservationIgnored private var watching: Task<Void, Never>?
  @ObservationIgnored private var deadline: Task<Void, Never>?
  @ObservationIgnored private var recoveries = 0
  @ObservationIgnored private var greeted = false
  @ObservationIgnored private var describedActive: String?
  @ObservationIgnored private var origin: URL?
  @ObservationIgnored private var directoryCache: [String: CachedDirectory] = [:]
  @ObservationIgnored private var webHost: CodeWebViewHost?
  @ObservationIgnored private var boxes: [WeakBox] = []
  @ObservationIgnored private var refreshInFlight: [String: Task<Void, Never>] = [:]
  @ObservationIgnored private var treeInFlight: [String: Task<CodeTree, any Error>] = [:]
  @ObservationIgnored private var statusInFlight: [String: Task<GitStatus?, Never>] = [:]

  private struct WeakBox {
    weak var box: EditorBox?
  }

  init() {
    Self.nextSessionID += 1
    sessionLabel = "sess#\(Self.nextSessionID)"
  }

  private struct CachedDirectory {
    var rawTree: CodeTree
    var tree: FileTree
    var status: GitStatus?
    var refreshedAt: ContinuousClock.Instant
  }

  private static let chosenKey = AccountDefaults.key("macCodeFolder")
  private static let freshWindow: Duration = .seconds(5)
  private static let answerWithin: Duration = .seconds(10)
  private static let recoveryLimit = 2

  static func of(_ pane: PaneID) -> CodeSession {
    if let found = byPane[pane] { return found }

    let live = PaneStore.shared.models

    for (closed, session) in byPane where live[closed] == nil {
      byPane.removeValue(forKey: closed)

      if spare == nil { spare = session } else { session.resetWebView() }
    }

    let session = spare ?? CodeSession()

    spare = nil
    byPane[pane] = session

    return session
  }

  static var focused: CodeSession { of(PaneStore.shared.docked.id) }

  var shownWebView: WKWebView? { webHost?.web }

  static func applyEditorSettings() {
    for session in byPane.values { session.webHost?.applyEditorSettings() }
    spare?.webHost?.applyEditorSettings()
  }

  static func languagesSeen() async -> [String] {
    var seen = Set<String>()
    let webs = (Array(byPane.values) + (spare.map { [$0] } ?? [])).compactMap { $0.webHost?.web }

    for web in webs {
      seen.formUnion(await EditorSettingsSync.readLanguagesSeen(from: web))
    }

    return seen.sorted()
  }

  func run(_ command: EditorCommand) {
    editor.run(command)

    if let web = webHost?.web { web.window?.makeFirstResponder(web) }
  }

  static func prewarm(_ client: VisorClient) {
    guard byPane.isEmpty, spare == nil else { return }

    let session = CodeSession()

    spare = session
    Task { await session.warm(client) }
  }

  private func warm(_ client: VisorClient) async {
    await show(nil, file: nil, client: client)

    guard webHost == nil, let directory, let url = Self.page(client, directory: directory.path, file: nil) else {
      return
    }

    _ = webView(url: url, client: client, editor: editor, environment: EnvironmentValues()) { _ in }
  }

  func show(_ directory: CodeDirectory?, file: String?, client: VisorClient?) async {
    guard let client else { return }

    if origin != client.server.origin {
      origin = client.server.origin
      directories = Resource()
      self.directory = nil
      directoryCache = [:]
      for task in refreshInFlight.values { task.cancel() }
      refreshInFlight = [:]
      for task in treeInFlight.values { task.cancel() }
      treeInFlight = [:]
      for task in statusInFlight.values { task.cancel() }
      statusInFlight = [:]
      resetWebView()
    }

    let savedPath = UserDefaults.standard.string(forKey: Self.chosenKey)

    if directories.value == nil {
      if let prefetchPath = directory?.path ?? savedPath, directoryCache[prefetchPath] == nil {
        prefetchTree(prefetchPath, client: client)
        prefetchStatus(prefetchPath, client: client)
      }

      await directories.load(client) { try await CodeService.directories.run(on: $0) }
    }

    let found = directories.value ?? []

    guard
      let target = directory ?? self.directory ?? found.first(where: { $0.path == savedPath }) ?? found.first
    else { return }

    if target.path == self.directory?.path {
      if let file { open(file) }
    } else {
      pick(target, file: file, client: client)
    }
  }

  static func page(_ client: VisorClient, directory: String, file: String?) -> URL? {
    client.codePage(
      [
        .init(name: "folder", value: directory), .init(name: "phone", value: "true"),
        .init(name: "mac", value: "true"),
      ] + (file.map { [.init(name: "file", value: $0)] } ?? []))
  }

  func pick(_ directory: CodeDirectory, file: String? = nil, client: VisorClient? = nil) {
    UserDefaults.standard.set(directory.path, forKey: Self.chosenKey)
    self.directory = directory
    opening = file
    pending = file
    restore = nil
    browsing = FileTree.Browsing(open: OpenDirectories.read(directory.path))

    if let cached = directoryCache[directory.path] {
      files = Resource()
      files.set(cached.tree)
      status = cached.status
    } else {
      files = Resource()
      status = nil
    }

    updateVisibleRows()

    if let webHost, editor.ready {
      let bridge = editor

      Task {
        let switched = await bridge.switchFolder(directory.path, file: file)

        if !switched, self.directory?.path == directory.path {
          CodeLog.reload("switchFolder failed")
          webHost.reload(directory: directory.path, file: file, editor: bridge)
        }
      }
    } else {
      editor = EditorBridge(directory: directory.path, menu: [])
      resetWebView()
    }

    if let client {
      if !isFresh(for: directory.path) || files.value == nil {
        prefetchTree(directory.path, client: client)
        prefetchStatus(directory.path, client: client)
      }

      Task { await refresh(client, force: false) }
    }
  }

  func open(_ path: String) {
    pending = path

    guard editor.ready, directory != nil else { return }

    send(path)
  }

  private func send(_ path: String) {
    let bridge = editor

    CodeLog.info("open \(sessionLabel) \(path)")

    Task {
      if !(await bridge.opens(path)), bridge === editor { recover("the page didn't take the file") }
    }
  }

  private func watch(_ bridge: EditorBridge) {
    watching?.cancel()
    watching = Task { [weak self] in
      for await (ready, active, refused) in Observations({ (bridge.ready, bridge.active, bridge.unavailable?.path) }) {
        guard let self, bridge === editor else { return }

        answered(ready: ready, active: active)
        dropUnlisted(refused, showing: active)
      }
    }
  }

  private func answered(ready: Bool, active: String?) {
    guard ready else {
      greeted = false
      describedActive = nil

      return
    }

    if let active { restore = active }

    if !greeted {
      greeted = true
      describedActive = active
      CodeLog.info("page ready, showing \(active ?? "nothing")")
      webHost?.describe(reason: "ready", activePath: active)
      reopen(showing: active)
    } else if active != describedActive {
      describedActive = active
      webHost?.describe(reason: "active", activePath: active)
    }

    if pending == nil || pending == active {
      if pending != nil, active == describedActive {
        webHost?.describe(reason: "open", activePath: active)
      }

      pending = nil
      recoveries = 0
      deadline?.cancel()
    }
  }

  // oxlint-disable-next-line visor/comments -- the server's file listing leaves out files Git ignores
  /// A file the listing leaves out can only come from a restored tab or a link, so the editor drops it instead of
  /// showing why it can't open it.
  func lists(_ path: String) -> Bool? {
    guard let directory, let tree = directoryCache[directory.path]?.rawTree else { return nil }

    return tree.files.contains { $0.path == path }
  }

  private func dropUnlisted(_ refused: String?, showing active: String?) {
    guard let refused, refused == active, lists(refused) == false else { return }

    if pending == refused { pending = nil }

    CodeLog.info("dropped \(refused): the listing leaves it out")
    editor.closeTab(refused)
  }

  fileprivate func pageStarted() {
    CodeLog.info("page started loading")
    restore = editor.active ?? restore
    greeted = false
    describedActive = nil
    editor.ready = false
    editor.active = nil
    editor.tabs = []
    editor.tabsReported = false
    deadline?.cancel()
  }

  fileprivate func pageFinished() {
    CodeLog.info("page finished loading, ready \(editor.ready)")

    if !editor.ready && !editor.tabsReported { expectAnswer() }
  }

  private func reopen(showing active: String?) {
    guard let target = pending ?? restore, target != active else { return }

    pending = target
    send(target)
  }

  private func expectAnswer() {
    deadline?.cancel()
    deadline = Task { [weak self] in
      do { try await Task.sleep(for: Self.answerWithin) } catch { return }

      self?.recover("the page loaded without its editor")
    }
  }

  private func recover(_ reason: String) {
    deadline?.cancel()

    guard let directory, let webHost, editor.problem == nil else { return }

    recoveries += 1

    guard recoveries <= Self.recoveryLimit else {
      CodeLog.error("giving up after \(Self.recoveryLimit) reloads: \(reason)")
      editor.problem = "The editor page stopped answering."

      return
    }

    CodeLog.reload(reason, count: recoveries)
    webHost.reload(directory: directory.path, file: pending ?? restore, editor: editor)
  }

  func reveal(_ path: String) {
    var parent = path
    var above = Set<String>()

    while let slash = parent.lastIndex(of: "/") {
      parent = String(parent[..<slash])
      above.insert(parent)
    }

    guard !above.isSubset(of: browsing.open) else { return }

    browsing.open.formUnion(above)
    updateVisibleRows()
  }

  func collapseAll() {
    browsing.open = []
    updateVisibleRows()

    if let directory { OpenDirectories.keep([], for: directory.path) }
  }

  func toggle(_ folder: String) {
    browsing.toggle(folder)
    updateVisibleRows()

    if let directory { OpenDirectories.keep(browsing.open, for: directory.path) }
  }

  func isFresh(for path: String) -> Bool {
    guard let cached = directoryCache[path] else { return false }

    return cached.refreshedAt.duration(to: ContinuousClock.now) < Self.freshWindow
  }

  func refresh(_ client: VisorClient?, force: Bool = true) async {
    guard let directory, let client else { return }

    let path = directory.path

    if !force, isFresh(for: path), files.value != nil { return }

    if let running = refreshInFlight[path] {
      await running.value

      return
    }

    let task = Task { await performRefresh(directory: directory, client: client) }

    refreshInFlight[path] = task
    await task.value

    if refreshInFlight[path] == task { refreshInFlight.removeValue(forKey: path) }
  }

  private func performRefresh(directory: CodeDirectory, client: VisorClient) async {
    let path = directory.path
    async let treeResult = refreshTree(directory: directory, client: client)
    async let statusRead = refreshStatus(directory: directory, client: client)
    let (tree, readStatus) = await (treeResult, statusRead)

    if let (rawTree, built) = tree {
      directoryCache[path] = CachedDirectory(
        rawTree: rawTree, tree: built, status: readStatus ?? directoryCache[path]?.status,
        refreshedAt: ContinuousClock.now)
    }

    guard directory == self.directory else { return }

    if let readStatus { status = readStatus }
  }

  private func refreshTree(directory: CodeDirectory, client: VisorClient) async -> (CodeTree, FileTree)? {
    let files = files
    let path = directory.path
    let existingRaw = directoryCache[path]?.rawTree
    let existingTree = directoryCache[path]?.tree
    var capturedRaw: CodeTree?

    await files.load(client) { client in
      let read = try await self.fetchTree(path, client: client)

      capturedRaw = read

      if let existingRaw, existingRaw == read, let existingTree { return existingTree }

      return await Task.detached { FileTree(read) }.value
    }

    if self.directory?.path == path { updateVisibleRows() }

    guard let capturedRaw, let built = files.value else { return nil }

    return (capturedRaw, built)
  }

  private func refreshStatus(directory: CodeDirectory, client: VisorClient) async -> GitStatus? {
    if let pending = statusInFlight.removeValue(forKey: directory.path) {
      return await pending.value
    }

    return try? await client.gitStatus(.directory(directory.path))
  }

  func webView(
    url: URL, client: VisorClient, editor: EditorBridge, environment: EnvironmentValues,
    leave: @escaping @MainActor (URL) -> Void
  ) -> WKWebView {
    if let webHost, webHost.matches(origin: client.server.origin, editor: editor) {
      webHost.leave = leave

      return webHost.web
    }

    resetWebView()

    let host = CodeWebViewHost(
      url: url, client: client, editor: editor, environment: environment, leave: leave
    ) { [weak self] loading in
      if loading { self?.pageStarted() } else { self?.pageFinished() }
    }

    webHost = host
    watch(editor)

    return host.web
  }

  func updateWebView(_ web: WKWebView, environment: EnvironmentValues, editor: EditorBridge) {
    guard let webHost, webHost.web === web else { return }

    webHost.apply(environment: environment, focus: editor.ready)
  }

  func registerBox(_ box: EditorBox, reason: String) {
    boxes.removeAll { $0.box == nil }

    if !boxes.contains(where: { $0.box === box }) { boxes.append(WeakBox(box: box)) }

    placeWebView(trigger: reason, requester: box)
  }

  func boxMovedToWindow(_ box: EditorBox) {
    placeWebView(trigger: "window", requester: box)
  }

  func unregisterBox(_ box: EditorBox) {
    let holds = webHost?.web.superview === box

    CodeLog.info("dismantle \(box.label) \(sessionLabel) holdsWeb=\(holds)")
    boxes.removeAll { $0.box == nil || $0.box === box }

    if holds { webHost?.web.removeFromSuperview() }

    placeWebView(trigger: "dismantle", requester: nil)
  }

  private func placeWebView(trigger: String, requester: EditorBox?) {
    boxes.removeAll { $0.box == nil }

    guard let webHost else { return }

    let web = webHost.web
    let target = boxes.last(where: { $0.box?.window != nil })?.box
    let prev =
      (web.superview as? EditorBox)?.label ?? (web.superview.map { String(describing: type(of: $0)) } ?? "none")

    guard let target else {
      if let requester, web.superview !== requester {
        CodeLog.info(
          "decline \(requester.label) trigger=\(trigger) \(web.label) heldBy=\(prev) reason=no-box-in-window")
      }

      return
    }

    if web.superview === target {
      if let requester, requester !== target {
        let reason = requester.window == nil ? "no-window" : "older-box"

        CodeLog.info(
          "decline \(requester.label) trigger=\(trigger) \(web.label) heldBy=\(target.label) reason=\(reason)")
      }

      return
    }

    CodeLog.info(
      "claim \(target.label) trigger=\(trigger) \(web.label) from=\(prev) boxWin=true webWin=\(web.window != nil)")
    target.attach(web)
    reattachedWebView(web)
  }

  func reattachedWebView(_ web: WKWebView) {
    guard let webHost, webHost.web === web else { return }

    webHost.resetFocus()
    CodeLog.info("editor moved into a pane, ready \(editor.ready)")

    Task {
      try? await Task.sleep(for: .milliseconds(500))
      webHost.describe(reason: "reattached", activePath: editor.active)
    }
  }

  func resetWebView() {
    watching?.cancel()
    deadline?.cancel()
    recoveries = 0
    greeted = false
    describedActive = nil
    webHost?.teardown()
    webHost = nil
  }

  #if DEBUG
    static func dumpAll() {
      let entries: [(String, CodeSession)] =
        byPane.map { ("pane:\($0.key)", $0.value) } + (spare.map { [("spare", $0)] } ?? [])

      CodeLog.notice("dump: \(entries.count) session(s)")

      for (label, session) in entries {
        session.dumpState(label: label)
      }
    }

    private func dumpState(label: String) {
      let webInfo: String

      if let webHost {
        let web = webHost.web
        let box =
          (web.superview as? EditorBox)?.label ?? (web.superview.map { String(describing: type(of: $0)) } ?? "none")
        let win = web.window.map { "win#\($0.windowNumber)" } ?? "none"
        let winVis = web.window.map { String($0.occlusionState.contains(.visible)) } ?? "none"
        let frame = "\(Int(web.frame.width))x\(Int(web.frame.height))"

        webInfo = "\(web.label) box=\(box) win=\(win) winVis=\(winVis) frame=\(frame) loading=\(web.isLoading)"
      } else {
        webInfo = "no-webHost"
      }

      CodeLog.notice(
        "dump [\(label)] dir=\(directory?.name ?? "none") ready=\(editor.ready) tabsReported=\(editor.tabsReported) tabs=\(editor.tabs.count) active=\(editor.active ?? "none") pending=\(pending ?? "none") opening=\(opening ?? "none") restore=\(restore ?? "none") dialog=\(editor.dialog) unavail=\(editor.unavailable?.path ?? "none") problem=\(editor.problem ?? "none") recoveries=\(recoveries) \(webInfo)"
      )
      webHost?.describe(reason: "dump", activePath: editor.active)
    }
  #endif

  private func updateVisibleRows() {
    visibleRows = files.value?.rows(browsing) ?? []
  }

  private func prefetchTree(_ path: String, client: VisorClient) {
    guard treeInFlight[path] == nil else { return }

    // oxlint-disable-next-line visor/comments -- detached so HTTP starts while WKWebView.init occupies the main actor
    treeInFlight[path] = Task.detached { try await CodeService.tree(path).run(on: client) }
  }

  private func prefetchStatus(_ path: String, client: VisorClient) {
    guard statusInFlight[path] == nil else { return }

    statusInFlight[path] = Task.detached { try? await client.gitStatus(.directory(path)) }
  }

  private func fetchTree(_ path: String, client: VisorClient) async throws -> CodeTree {
    if let pending = treeInFlight.removeValue(forKey: path) {
      return try await pending.value
    }

    return try await CodeService.tree(path).run(on: client)
  }
}

final class TrackedEditorWebView: WKWebView {
  private static var nextID = 0
  let label: String

  override init(frame: CGRect, configuration: WKWebViewConfiguration) {
    Self.nextID += 1
    self.label = "web#\(Self.nextID)"
    super.init(frame: frame, configuration: configuration)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { nil }

  override func viewDidMoveToSuperview() {
    super.viewDidMoveToSuperview()
    logLocation("superview")
  }

  override func viewDidMoveToWindow() {
    super.viewDidMoveToWindow()
    logLocation("window")
  }

  private func logLocation(_ event: String) {
    let box =
      (superview as? EditorBox)?.label ?? (superview.map { String(describing: type(of: $0)) } ?? "none")
    let win = window.map { "win#\($0.windowNumber)" } ?? "none"
    let vis = window.map { String($0.occlusionState.contains(.visible)) } ?? "none"

    CodeLog.info("web moved (\(event)) \(label) box=\(box) win=\(win) winVis=\(vis)")
  }
}

@MainActor
private final class CodeWebViewHost {
  let web: TrackedEditorWebView
  let origin: URL
  let editor: EditorBridge
  let client: VisorClient
  let navigation: EditorWebView.Coordinator
  let external: ExternalEditorHost
  var leave: @MainActor (URL) -> Void
  private var environment: EnvironmentValues
  private var watching: [NSKeyValueObservation] = []
  private var focused = false

  init(
    url: URL, client: VisorClient, editor: EditorBridge, environment: EnvironmentValues,
    leave: @escaping @MainActor (URL) -> Void, loading: @escaping @MainActor (Bool) -> Void
  ) {
    self.origin = client.server.origin
    self.editor = editor
    self.client = client
    self.leave = leave
    self.environment = environment
    self.navigation = EditorWebView.Coordinator(server: client.server, editor: editor)
    self.external = ExternalEditorHost(client: client)

    let configuration = navigation.configuration()

    external.install(in: configuration.userContentController)
    EditorWindowLook.install(environment, in: configuration)
    EditorSettingsSync.install(in: configuration)

    let web = TrackedEditorWebView(frame: .zero, configuration: configuration)

    web.navigationDelegate = navigation
    EditorWindowLook.clear(web)
    #if DEBUG
      web.isInspectable = true
      CodeFaults.watch(web)
    #endif
    self.web = web

    watching = [
      web.observe(\.url) { [weak self] web, _ in
        MainActor.assumeIsolated {
          guard let self, let page = web.url, page.sameOrigin(as: self.origin), page.path() != "/code" else { return }

          self.leave(page)
          web.goBack()
        }
      },
      web.observe(\.isLoading) { [weak self] web, _ in
        MainActor.assumeIsolated {
          if let self, !web.isLoading {
            EditorWindowLook.reapply(self.environment, to: web)
            EditorSettingsSync.apply(to: web, force: true)
          }

          loading(web.isLoading)
        }
      },
    ]
    editor.load(url, in: web, client: client)
  }

  func matches(origin: URL, editor: EditorBridge) -> Bool {
    self.origin == origin && self.editor === editor
  }

  func reload(directory: String, file: String?, editor: EditorBridge) {
    guard let url = CodeSession.page(client, directory: directory, file: file) else { return }

    editor.load(url, in: web, client: client)
  }

  func applyEditorSettings() {
    EditorSettingsSync.apply(to: web)
  }

  func resetFocus() {
    focused = false
  }

  // oxlint-disable-next-line visor/comments -- WebKit stops drawing a page whose window AppKit reports as covered
  /// Logs what the page draws, never its text, and whether AppKit counts the window as visible.
  func describe(reason: String, activePath: String?) {
    let script = """
      const editor = document.querySelector('.cm-editor')?.getBoundingClientRect();
      const urlFile = new URLSearchParams(location.search).get('file') || 'none';
      return [
        'vis=' + document.visibilityState,
        'rect=' + (editor ? Math.round(editor.width) + 'x' + Math.round(editor.height) : 'none'),
        'lines=' + document.querySelectorAll('.cm-line').length,
        'urlFile=' + urlFile
      ].join(' ');
      """
    let webLabel = web.label
    let boxLabel =
      (web.superview as? EditorBox)?.label ?? (web.superview.map { String(describing: type(of: $0)) } ?? "none")
    let winTag = web.window.map { "win#\($0.windowNumber)" } ?? "none"
    let visible = web.window.map { String($0.occlusionState.contains(.visible)) } ?? "none"
    let active = activePath ?? "none"

    web.callAsyncJavaScript(script, in: nil, in: .page) { result in
      let page = (try? result.get()) as? String ?? "no answer"

      CodeLog.notice(
        "page [\(reason)] \(webLabel) box=\(boxLabel) win=\(winTag) winVis=\(visible) active=\(active) \(page)")
    }
  }

  func apply(environment: EnvironmentValues, focus: Bool) {
    self.environment = environment
    EditorWindowLook.apply(environment, to: web)

    guard focus, !focused else { return }

    focused = true
    web.needsLayout = true
    web.needsDisplay = true
    web.window?.makeFirstResponder(web)
  }

  func teardown() {
    watching.removeAll()
    web.removeFromSuperview()
    navigation.release(web)
    ExternalEditorHost.remove(from: web.configuration.userContentController)
  }
}
