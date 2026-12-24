import CoreGraphics
import Foundation
import Observation
import VisorKit

@Observable
final class RexWindowPaneModel {
  enum ConnectionState: Equatable {
    case connecting, live, reconnecting, closed
    case failed(String)
  }

  let machineURL: String?
  let sessionID: String
  let windowID: String
  private(set) var focusedBlock: String?
  private(set) var focusOrder: [String] = []
  private(set) var panes: [String: TerminalPaneModel] = [:]
  private(set) var loading = true
  private(set) var failure: String?
  private(set) var closedInRex = false
  private var lastSessionName: String?
  private var lastWindowName: String?
  private var member: LinkMember?
  @ObservationIgnored private weak var app: AppModel?
  @ObservationIgnored private var followedList: RexList?
  @ObservationIgnored private var opening: Task<Void, Never>?
  @ObservationIgnored private var watching = false
  @ObservationIgnored private var run = 0

  init(machine: String?, session: String, window: String) {
    machineURL = machine
    sessionID = session
    windowID = window
  }

  isolated deinit { detach() }

  var stored: PaneContent { .rex(machine: machineURL, session: sessionID, window: windowID) }

  var session: RexSessions.Session? {
    followedList?.sessions?.sessions.first { $0.id == sessionID }
  }

  var window: RexSessions.Window? {
    session?.windows.first { $0.id == windowID }
  }

  var windowIndex: Int {
    (session?.windows.firstIndex { $0.id == windowID } ?? 0) + 1
  }

  var sessionName: String {
    session?.name ?? lastSessionName ?? "Rex"
  }

  var windowName: String {
    window?.name(windowIndex) ?? lastWindowName ?? "Window"
  }

  var machineName: String {
    MacRexMachines.machineName(for: machineURL, app: app ?? .shared)
  }

  var title: String { "\(sessionName) › \(windowName)" }

  var subtitle: String { "Rex · \(machineName)" }

  var showsLiveTerminal: Bool {
    let shown = (focusedBlock ?? window?.shown).flatMap { panes[$0] }

    return !closedInRex && failure == nil && !panes.isEmpty && shown?.showsChat != true
  }

  var loneTerminal: TerminalPaneModel? {
    guard let window, window.panes.count == 1 else { return nil }

    return window.panes.first.flatMap { panes[$0.id] }
  }

  var status: RexStatus {
    guard let window, let list = followedList else { return .idle }

    let rank: [RexStatus] = [.blocked, .error, .working, .done, .idle]
    let current = window.panes.map { list.status(of: $0) }

    return rank.first { current.contains($0) } ?? .idle
  }

  func status(of pane: RexSessions.Pane) -> RexStatus {
    followedList?.status(of: pane) ?? pane.status
  }

  var connectionState: ConnectionState {
    if let failure { return .failed(failure) }

    if closedInRex { return .closed }

    if loading && panes.isEmpty { return .connecting }

    let activities = panes.values.map(\.activity)

    if activities.contains(.reconnecting) { return .reconnecting }

    if activities.contains(.live) { return .live }

    return .connecting
  }

  var settled: Bool {
    if failure != nil || closedInRex { return true }

    guard let window else { return false }

    let shown = window.resolvedFrames(in: CGRect(x: 0, y: 0, width: 1, height: 1), gap: 0).keys.compactMap { panes[$0] }

    return !shown.isEmpty && shown.allSatisfy { $0.activity != .starting }
  }

  func open(_ app: AppModel) {
    self.app = app

    guard followedList == nil, opening == nil else { return }

    failure = nil
    closedInRex = false
    loading = true
    run += 1
    let currentRun = run

    opening = Task {
      await connect(app, run: currentRun)

      if self.run == currentRun { opening = nil }
    }
  }

  func retry() {
    guard let app else { return }

    detach()
    open(app)
  }

  func detach() {
    run += 1
    watching = false
    opening?.cancel()
    opening = nil

    for terminal in panes.values { terminal.detach() }

    panes = [:]
    followedList?.stopFollowing()
    followedList = nil
  }

  func focus(_ block: String) {
    guard window?.panes.contains(where: { $0.id == block }) == true else { return }

    focusedBlock = block
    focusOrder = [block] + focusOrder.filter { $0 != block }
  }

  func canMoveFocus(_ side: PaneSide) -> Bool {
    guard let window, window.panes.count > 1, let current = focusedBlock ?? window.shown else { return false }

    return window.neighbor(of: current, side, recent: focusOrder) != nil
  }

  func moveFocus(_ side: PaneSide) -> Bool {
    guard let window, window.panes.count > 1, let current = focusedBlock ?? window.shown,
      let next = window.neighbor(of: current, side, recent: focusOrder)
    else { return false }

    focus(next)

    return true
  }

  func enter(from edge: PaneSide) {
    guard let window, let next = window.entryPane(from: edge, recent: focusOrder) else { return }

    focus(next)
  }

  private func connect(_ app: AppModel, run currentRun: Int) async {
    do {
      if machineURL != nil, app.group.link == nil { await app.group.load() }

      guard self.run == currentRun, !Task.isCancelled else { return }

      let resolved = MacRexMachines.resolveMember(for: machineURL, app: app)

      if machineURL != nil, resolved == nil, app.viewing?.url != machineURL, app.group.link?.selfURL != machineURL {
        throw NotLinked()
      }

      let client = try await app.paneClient(resolved)

      guard self.run == currentRun, !Task.isCancelled else { return }

      let list = app.terminals.list(for: resolved)

      member = resolved
      followedList = list
      list.follow(client)

      if list.sessions == nil { await list.load(client) }

      guard self.run == currentRun, !Task.isCancelled else { return }

      reconcile()
      watching = true
      watch(list)
    } catch is CancellationError {
      return
    } catch {
      guard self.run == currentRun else { return }

      loading = false
      failure = member.map { LinkedGroup.problem(error, instance: $0) } ?? error.localizedDescription
    }
  }

  private func watch(_ list: RexList) {
    guard watching, followedList === list else { return }

    withObservationTracking {
      _ = list.sessions
      _ = list.error
    } onChange: { [weak self] in
      Task { @MainActor in
        guard let self, self.watching, self.followedList === list else { return }

        self.reconcile()
        self.watch(list)
      }
    }
  }

  private func reconcile() {
    guard let list = followedList else { return }

    guard let sessions = list.sessions else {
      if let error = list.error {
        loading = false
        failure = member.map { LinkedGroup.problem(error, instance: $0) } ?? error.localizedDescription
      }

      return
    }

    loading = false

    guard sessions.available else {
      detachTerminals()
      closedInRex = true

      return
    }

    guard let session = sessions.sessions.first(where: { $0.id == sessionID }),
      let window = session.windows.first(where: { $0.id == windowID }),
      !window.panes.isEmpty
    else {
      detachTerminals()
      closedInRex = true

      return
    }

    closedInRex = false
    failure = nil
    lastSessionName = session.name
    let tabNumber = (session.windows.firstIndex { $0.id == windowID } ?? 0) + 1

    lastWindowName = window.name(tabNumber)

    let liveIDs = Set(window.panes.map(\.id))

    for (id, terminal) in panes where !liveIDs.contains(id) {
      terminal.detach()
      panes[id] = nil
    }

    for pane in window.panes where panes[pane.id] == nil {
      panes[pane.id] = TerminalPaneModel(source: .rex(session: sessionID, block: pane.id, on: member))
    }

    focusOrder = focusOrder.filter(liveIDs.contains)

    if let focused = focusedBlock, liveIDs.contains(focused) {
      if focusOrder.first != focused { focusOrder = [focused] + focusOrder.filter { $0 != focused } }
    } else {
      let next = focusOrder.first ?? window.shown

      focusedBlock = next

      if let next { focusOrder = [next] + focusOrder.filter { $0 != next } }
    }
  }

  private func detachTerminals() {
    for terminal in panes.values { terminal.detach() }

    panes = [:]
    focusedBlock = nil
    focusOrder = []
  }
}
