import AppKit
import SwiftUI
import VisorKit
import WebKit

@Observable
final class CodeSession {
  @ObservationIgnored private static var nextSessionID = 0

  @ObservationIgnored let sessionLabel: String
  private(set) var directories = Resource<[CodeDirectory]>()
  private(set) var directory: CodeDirectory?
  private(set) var editor = EditorBridge(directory: "", menu: [])
  private(set) var opening: String?
  private(set) var pending: String?
  private(set) var files = Resource<FileTree>()
  private(set) var status: GitStatus?
  private(set) var git: GitModel?
  var gitOpen = UserDefaults.standard.bool(forKey: gitOpenKey) {
    didSet { UserDefaults.standard.set(gitOpen, forKey: Self.gitOpenKey) }
  }
  private(set) var visibleRows: [FileTree.Row] = []
  var browsing = FileTree.Browsing()
  @ObservationIgnored private var pendingLine: Int?
  @ObservationIgnored private var restore: String?
  @ObservationIgnored private var moving: (path: String, from: EditorBridge)?
  @ObservationIgnored private var watching: Task<Void, Never>?
  @ObservationIgnored private var deadline: Task<Void, Never>?
  @ObservationIgnored private var recoveries = 0
  @ObservationIgnored private var greeted = false
  @ObservationIgnored private var describedActive: String?
  @ObservationIgnored private var origin: URL?
  private let trees = CodeTreeCache()
  @ObservationIgnored private var webHost: CodeWebViewHost?
  private let placement = EditorPlacement()

  init() {
    Self.nextSessionID += 1
    sessionLabel = "sess#\(Self.nextSessionID)"
  }

  private static let gitOpenKey = "code.git.open"
  private static let chosenKey = AccountDefaults.key("macCodeFolder")
  private static let answerWithin: Duration = .seconds(10)
  private static let recoveryLimit = 2
  private static let changesRest: Duration = .seconds(1)
  private static let statusEvery: Duration = .seconds(15)

  var shownWebView: WKWebView? { webHost?.web }

  var unpicked: Bool { editor.tabsReported && !editor.dialog && editor.active == nil && pending == nil }

  func run(_ command: EditorCommand) {
    editor.run(command)

    webHost?.takeFocus()
  }

  func show(_ directory: CodeDirectory?, file: String?, line: Int? = nil, client: VisorClient?) async {
    guard let client else { return }

    if origin != client.server.origin {
      origin = client.server.origin
      directories = Resource()
      self.directory = nil
      git = nil
      trees.reset()
      resetWebView()
    }

    let savedPath = UserDefaults.standard.string(forKey: Self.chosenKey)

    if directories.value == nil {
      if let prefetchPath = directory?.path ?? savedPath, trees[prefetchPath] == nil {
        trees.prefetch(prefetchPath, client: client)
      }

      await directories.load(client) { try await CodeService.directories.run(on: $0) }
    }

    let found = directories.value ?? []

    let asked = directory.map { asked in found.first { $0.path == asked.path } ?? asked }

    guard
      let target = asked ?? self.directory ?? found.first(where: { $0.path == savedPath }) ?? found.first
    else { return }

    if target.path == self.directory?.path {
      if let file { open(file, line: line) }
    } else {
      pick(target, file: file, line: line, client: client)
    }
  }

  static func page(_ client: VisorClient, directory: String, file: String?) -> URL? {
    client.codePage(
      [
        .init(name: "folder", value: directory), .init(name: "phone", value: "true"),
        .init(name: "mac", value: "true"),
      ] + (file.map { [.init(name: "file", value: $0)] } ?? []))
  }

  func pick(_ directory: CodeDirectory, file: String? = nil, line: Int? = nil, client: VisorClient? = nil) {
    UserDefaults.standard.set(directory.path, forKey: Self.chosenKey)
    self.directory = directory
    git = GitModel(target: .directory(directory.path))
    opening = file
    pending = file
    pendingLine = line
    restore = nil
    browsing = FileTree.Browsing(open: OpenDirectories.read(directory.path))

    if let cached = trees[directory.path] {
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
        let switched = await bridge.switchFolder(directory.path, file: file, line: line)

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
      if !trees.isFresh(directory.path) || files.value == nil { trees.prefetch(directory.path, client: client) }

      Task { await refresh(client, force: false) }
    }
  }

  func pages(at path: String, in chosen: CodeDirectory? = nil, line: Int? = nil) -> [Route]? {
    (chosen ?? directory).map { Place.code.path + [.editor($0, path, line: line)] }
  }

  func open(_ path: String, line: Int? = nil) {
    pending = path
    pendingLine = line

    if moving?.path != path { moving = nil }

    guard editor.ready, directory != nil else { return }

    send(path, line: line)
  }

  func take(_ path: String, from other: CodeSession) {
    guard other !== self else { return }

    moving = (path, other.editor)
    finishMove()
  }

  private func finishMove() {
    guard let (path, from) = moving, editor.ready, editor.active == path, editor.directory == from.directory else {
      return
    }

    moving = nil

    let bridge = editor

    Task { await from.hand(path, to: bridge) }
  }

  func focusEditor() {
    webHost?.takeFocus()
  }

  private func send(_ path: String, line: Int? = nil) {
    let bridge = editor

    CodeLog.info("open \(sessionLabel) \(path)")

    Task {
      if !(await bridge.opens(path, line: line)), bridge === editor { recover("the page didn't take the file") }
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
      pendingLine = nil
      recoveries = 0
      deadline?.cancel()
    }

    finishMove()
  }

  // oxlint-disable-next-line visor/comments -- the server's file listing leaves out files Git ignores
  /// A file the listing leaves out can only come from a restored tab or a link, so the editor drops it instead of
  /// showing why it can't open it.
  func lists(_ path: String) -> Bool? {
    guard let directory, let tree = trees[directory.path]?.raw else { return nil }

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
    guard let target = pending ?? restore, target != active || pendingLine != nil else { return }

    pending = target
    send(target, line: pendingLine)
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

  func show(_ path: String) {
    reveal(path)

    if browsing.open.insert(path).inserted { updateVisibleRows() }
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

  func refresh(_ client: VisorClient?, force: Bool = true) async {
    guard let directory, let client else { return }

    let path = directory.path

    if !force, trees.isFresh(path), files.value != nil { return }

    await trees.once(path) { await self.performRefresh(directory: directory, client: client) }
  }

  func followFiles(_ client: VisorClient?, in window: WindowVisibility) async {
    guard let directory, let client else { return }

    let path = directory.path

    await refresh(client, force: false)

    for await _ in client.codeChanges(in: path) {
      await window.seen()

      guard !Task.isCancelled else { return }

      await trees.freshly(path) { await self.performRefresh(directory: directory, client: client) }

      do { try await Task.sleep(for: Self.changesRest) } catch { return }
    }
  }

  // oxlint-disable-next-line visor/comments -- the server tells only of files it lists, and .git isn't one
  /// A commit or a new branch changes no file, so nothing tells of it and Git's status is asked for.
  func followStatus(_ client: VisorClient?, in window: WindowVisibility) async {
    guard let directory, let client else { return }

    while true {
      do { try await Task.sleep(for: Self.statusEvery) } catch { return }

      await window.seen()

      guard let read = await trees.status(directory.path, client: client), !Task.isCancelled else { continue }

      if directory == self.directory, read != status { await refresh(client) }
    }
  }

  private func performRefresh(directory: CodeDirectory, client: VisorClient) async {
    let path = directory.path
    async let treeResult = refreshTree(directory: directory, client: client)
    async let statusRead = trees.status(path, client: client)
    let (tree, readStatus) = await (treeResult, statusRead)

    if let (raw, built) = tree { trees.keep(path, raw: raw, tree: built, status: readStatus) }

    guard directory == self.directory else { return }

    if let readStatus { status = readStatus }
  }

  private func refreshTree(directory: CodeDirectory, client: VisorClient) async -> (CodeTree, FileTree)? {
    let files = files
    let path = directory.path
    let existingRaw = trees[path]?.raw
    let existingTree = trees[path]?.tree
    var capturedRaw: CodeTree?

    await files.load(client) { client in
      let read = try await self.trees.tree(path, client: client)

      capturedRaw = read

      if let existingRaw, existingRaw == read, let existingTree { return existingTree }

      return await Task.detached { FileTree(read) }.value
    }

    if self.directory?.path == path { updateVisibleRows() }

    guard let capturedRaw, let built = files.value else { return nil }

    return (capturedRaw, built)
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
    placement.add(box)
    placeWebView(trigger: reason, requester: box)
  }

  func boxMovedToWindow(_ box: EditorBox) {
    placeWebView(trigger: "window", requester: box)
  }

  func unregisterBox(_ box: EditorBox) {
    let held = placement.remove(box, holding: webHost?.web)

    CodeLog.info("dismantle \(box.label) \(sessionLabel) holdsWeb=\(held)")
    placeWebView(trigger: "dismantle", requester: nil)
  }

  private func placeWebView(trigger: String, requester: EditorBox?) {
    guard let webHost, placement.place(webHost.web, trigger: trigger, requester: requester) else { return }

    webHost.movedIntoBox()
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
    func dumpState(label: String) {
      CodeLog.notice(
        "dump [\(label)] dir=\(directory?.name ?? "none") ready=\(editor.ready) tabsReported=\(editor.tabsReported) tabs=\(editor.tabs.count) active=\(editor.active ?? "none") pending=\(pending ?? "none") opening=\(opening ?? "none") restore=\(restore ?? "none") dialog=\(editor.dialog) unavail=\(editor.unavailable?.path ?? "none") problem=\(editor.problem ?? "none") recoveries=\(recoveries) \(webHost?.dumped ?? "no-webHost")"
      )
      webHost?.describe(reason: "dump", activePath: editor.active)
    }
  #endif

  private func updateVisibleRows() {
    visibleRows = files.value?.rows(browsing) ?? []
  }
}

extension EditorBridge {
  fileprivate func hand(_ path: String, to other: EditorBridge) async {
    guard let edits = try? await call(.readEdits, ["path": path]) as? [String: Any], let text = edits["text"],
      (try? await other.call(.takeEdits, ["path": path, "edits": edits])) as? Bool == true
    else { return }

    _ = try? await call(.leaveTab, ["path": path, "text": text])
  }
}
