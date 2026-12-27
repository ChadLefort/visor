import SwiftUI
import TerminalCore
import UniformTypeIdentifiers
import VisorKit

@Observable
final class TerminalPaneModel {
  enum Activity: Equatable {
    case starting, live, reconnecting, ended
    case failed(String)
  }

  private enum Shell {
    case shown(TerminalSource)
    case own(id: String?, place: PaneShellPlace)
  }

  private(set) var session: TerminalSession?
  var fontSize: Double
  var watched = false {
    didSet { if watched { finished = false } }
  }
  private(set) var renewed = false
  let chat = TerminalChatModel()
  private var chattingWith: String?
  private var shell: Shell
  private var finished = false
  private var failure: String?
  private var opening: Task<Void, Never>?
  private var run = 0
  private var ended = false
  private let agent: Bool
  private var lost: String?
  private var proven: Bool
  private let vmLabel: String?
  @ObservationIgnored private weak var app: AppModel?
  @ObservationIgnored private var client: VisorClient?
  @ObservationIgnored private var onThisMac = false

  init(source: TerminalSource) {
    agent = false
    shell = .shown(source)
    fontSize = TerminalSettings.defaultFontSize
    proven = false
    vmLabel = nil
  }

  init(
    shell id: String? = nil, in place: PaneShellPlace = .home, fontSize: Double? = nil, agent: Bool = false,
    proven: Bool? = nil, vmName: String? = nil
  ) {
    self.agent = agent
    shell = .own(id: id, place: place)
    self.fontSize = fontSize ?? TerminalSettings.defaultFontSize
    self.proven = proven ?? (id != nil)
    vmLabel = vmName
  }

  isolated deinit { session?.stop() }

  var isAgent: Bool { agent }

  private var source: TerminalSource? {
    switch shell {
    case .shown(let source): source
    case .own(let id, _): id.map { .shell($0, on: nil) }
    }
  }

  var shellID: String? {
    if case .own(let id, _) = shell { id } else { nil }
  }

  var vmFolder: String? {
    if case .own(_, let place) = shell { place.vmFolder } else { nil }
  }

  var ownsShell: Bool {
    if case .own = shell { true } else { false }
  }

  var running: String? {
    guard ownsShell, let front = session?.foreground, front.busy else { return nil }

    return front.program
  }

  var hasUnopenedShell: Bool { shellID != nil && session == nil && failure == nil }

  var mirrorsRex: Bool {
    if case .shown(.rex) = shell { true } else { false }
  }

  private var rexPane: RexSessions.Pane? {
    guard case .rex(_, let block, let member) = source else { return nil }

    return app?.terminals.list(for: member).sessions?.locate(block)?.pane
  }

  var harness: TerminalHarness? {
    guard session != nil, let app else { return nil }

    return switch source {
    case .shell(let id, nil): app.terminals.harnesses[id]
    case .rex: rexPane.flatMap(TerminalHarness.init)
    default: nil
    }
  }

  var showsChat: Bool { chattingWith != nil && harness?.id == chattingWith }

  var chatTarget: (session: TerminalSession, client: VisorClient, source: TerminalChatSource)? {
    guard let session, let client else { return nil }

    return switch source {
    case .shell(let id, _): (session, client, .shell(id))
    case .rex(let name, let block, _): (session, client, .rex(session: name, block: block))
    default: nil
    }
  }

  func openLink(_ link: URL) {
    guard let client else { return }

    if link.isFileURL { return Self.openFile(link) }

    Task { await SystemLinks.open(SitesService.reachable(link, from: client)) }
  }

  // oxlint-disable-next-line visor/comments -- macOS runs programs, and what opens in Terminal, when they are opened
  /// Opens a file as Finder would, but only shows one that would run.
  private static func openFile(_ file: URL) {
    let file = file.resolvingSymlinksInPath()
    let app = NSWorkspace.shared.urlForApplication(toOpen: file)

    if app == nil || app?.lastPathComponent == "Terminal.app" || runs(file) {
      NSWorkspace.shared.activateFileViewerSelecting([file])
    } else {
      NSWorkspace.shared.open(file)
    }
  }

  // oxlint-disable-next-line visor/comments -- Ghostty and other terminals open scripts too, and run them
  private static func runs(_ file: URL) -> Bool {
    guard let type = try? file.resourceValues(forKeys: [.contentTypeKey]).contentType else { return false }

    return type.conforms(to: .executable) || type.identifier == "com.apple.terminal.shell-script"
      || type.conforms(to: .script) && FileManager.default.isExecutableFile(atPath: file.path(percentEncoded: false))
  }

  func file(_ text: String) -> URL? {
    guard onThisMac, vmFolder == nil else { return nil }

    let written = text.replacing(/(:\d+)+$/, with: "").replacing("\\ ", with: " ")
    let path = (written as NSString).expandingTildeInPath
    let full = path.hasPrefix("/") ? path : (folder ?? rexPane?.folder).map { "\($0)/\(path)" }

    guard let full, FileManager.default.fileExists(atPath: full) else { return nil }

    return URL(filePath: full).standardizedFileURL
  }

  func toggleChat() { chattingWith = showsChat ? nil : harness?.id }

  func showTerminal() { chattingWith = nil }

  var stored: PaneContent? {
    guard case .own(let id, let place) = shell else { return nil }

    let kept = place.vmFolder == nil ? folder ?? place.folder : place.folder

    return .terminal(shell: id ?? "", folder: kept, fontSize: fontSize)
  }

  var title: String {
    if let title = session?.title, !title.isEmpty { return title }

    if let front = session?.foreground, front.busy { return front.program }

    return switch shell {
    case .shown(.rex): rexPane?.label ?? "Rex pane"
    case .own(_, let place) where place.vmFolder != nil:
      vmLabel ?? place.vmFolder?.split(separator: "/").last.map(String.init) ?? "VM"
    #if DEBUG
      case .shown(.sample): "Sample"
    #endif
    default: "Terminal"
    }
  }

  var subtitle: String? {
    if let vmFolder { return "SSH · \(Self.short(vmFolder))" }

    return session?.foreground?.label ?? (session?.directory ?? startingFolder).map(Self.short)
  }

  var activity: Activity {
    if let failure { return .failed(failure) }

    return switch session?.status {
    case nil, .connecting: .starting
    case .live: .live
    case .reconnecting: .reconnecting
    case .ended: .ended
    case .failed(let message): .failed(message)
    }
  }

  var status: RexStatus {
    if case .failed = activity { return .error }

    if finished { return .done }

    return session?.foreground?.busy == true ? .working : .idle
  }

  private var folder: String? { session?.foreground?.folder ?? session?.directory }

  private var startingFolder: String? {
    if case .own(_, .folder(let path)) = shell { path } else { nil }
  }

  // oxlint-disable-next-line visor/comments -- the server's shells run under its own user, whose home this Mac can't ask for
  /// The shell's folder is a path on the server, whose home folder this Mac can't ask for, so the home is read
  /// from the path's own shape.
  static func short(_ path: String) -> String {
    path.replacing(/^\/(Users|home)\/[^\/]+/, with: "~")
  }

  func open(_ app: AppModel) {
    self.app = app

    guard session == nil, opening == nil, !ended else { return }

    failure = nil
    run += 1

    let run = run

    opening = Task {
      await start(app, run)

      if self.run == run { opening = nil }
    }
  }

  func attach(_ id: String, folder: String) {
    guard let app else { return }

    session?.stop()
    session = nil
    failure = nil
    ended = false
    shell = .own(id: id, place: .folder(folder))
    proven = true
    open(app)
  }

  func restart() {
    guard case .own(_, let place) = shell, let app else { return }

    session?.stop()

    let next = place.vmFolder == nil ? folder.map(PaneShellPlace.folder) ?? place : place

    shell = .own(id: nil, place: next)
    session = nil
    proven = false

    open(app)
  }

  // oxlint-disable-next-line visor/comments -- the server keeps a pane shell with no subscriber and replays it
  /// Stops showing the terminal. A pane's own shell stays on the server, which replays it to the next `open`.
  func detach() {
    run += 1
    opening = nil
    chat.stop()
    session?.stop()
    session = nil
  }

  @discardableResult
  func end() -> Task<Void, Never>? {
    ended = true
    detach()

    guard case .own(let id?, _) = shell else { return nil }

    let app = app ?? .shared

    return Task { [client] in
      var client = client

      if client == nil { client = try? await app.paneClient(nil) }

      if let client { try? await ShellConnection(client: client, id: id).close() }
    }
  }

  private func start(_ app: AppModel, _ run: Int) async {
    do {
      let client = try await app.paneClient(source?.member)
      let named = shellID
      let source = try await started(client)

      guard self.run == run else {
        if ended, named == nil, case .shell(let id, _) = source {
          try? await ShellConnection(client: client, id: id).close()
        }

        return
      }

      let session = try TerminalSession(transport: Self.transport(client, source), theme: ThemeStore.shared.theme)

      self.client = client
      self.session = session
      lost = nil
      follow(session)
      Task { onThisMac = await Task.detached { ExternalEditor.isThisMac(client.server.origin) }.value }
    } catch is CancellationError {
      return
    } catch {
      failure = source?.member.map { LinkedGroup.problem(error, instance: $0) } ?? error.localizedDescription
      keepLost()
    }
  }

  // oxlint-disable-next-line visor/comments -- a server refuses a signed-out client as it refuses a shell it no longer has
  /// A refusal reads the same whether the shell is gone or the server won't answer this client at all. In the
  /// second case no new shell is named either, and the pane keeps the one it had for when the server answers.
  private func keepLost() {
    guard let lost, case .own(nil, let place) = shell else { return }

    shell = .own(id: lost, place: place)
    proven = true
    renewed = false
    self.lost = nil
  }

  // oxlint-disable-next-line visor/comments -- the server names a pane shell and starts it when it is first opened
  /// The server names a pane's shell here and starts it when the terminal first opens it, at the pane's size.
  private func started(_ client: VisorClient) async throws -> TerminalSource {
    if let source { return source }

    guard case .own(_, let place) = shell else { throw CancellationError() }

    let id = try await named(client, at: place)

    shell = .own(id: id, place: place)

    return .shell(id, on: nil)
  }

  // oxlint-disable-next-line visor/comments -- the server answers 409 once it holds as many pane shells as it allows
  /// The server refuses a shell past its limit with 409. A closed pane's shell, kept for Reopen Closed Pane, then
  /// gives its room up.
  private func named(_ client: VisorClient, at place: PaneShellPlace) async throws -> String {
    do {
      return try await ShellConnection.startPaneShell(client, in: place, host: PaneInstall.id, agent: agent)
    } catch let error as VisorError {
      guard error.status == 409, await PaneStore.shared.endClosedShell(agentFirst: agent) else { throw error }

      return try await ShellConnection.startPaneShell(client, in: place, host: PaneInstall.id, agent: agent)
    }
  }

  private static func transport(_ client: VisorClient, _ source: TerminalSource) -> any TerminalTransport {
    switch source {
    case .shell(let id, _): ShellConnection(client: client, id: id)
    case .rex(let session, let block, _): RexConnection(client: client, session: session, block: block)
    #if DEBUG
      case .sample: SampleTransport()
    #endif
    }
  }

  private func follow(_ session: TerminalSession) {
    let busy = session.foreground?.busy == true

    withObservationTracking {
      _ = session.status
      _ = session.foreground
    } onChange: { [weak self] in
      Task { @MainActor in
        guard let self, self.session === session else { return }

        self.changed(session, wasBusy: busy)

        if self.session === session { self.follow(session) }
      }
    }
  }

  // oxlint-disable-next-line visor/comments -- the server answers 400 or 404 for a shell it no longer has
  /// The server refuses a shell it no longer has, as after it restarted, and a pane's own shell then starts again
  /// where it was. A shell that was never seen live and is refused is a real failure, and stays one.
  private func changed(_ session: TerminalSession, wasBusy: Bool) {
    if wasBusy, session.foreground?.busy == false, !watched { finished = true }

    switch session.status {
    case .live:
      proven = true
    case .failed where proven && ownsShell:
      lost = shellID
      renewed = true
      restart()
    default: break
    }
  }

  func settled() { renewed = false }
}

extension PaneShellPlace {
  fileprivate var folder: String? {
    switch self {
    case .folder(let path): path
    case .vm(let folder): folder
    default: nil
    }
  }
}
