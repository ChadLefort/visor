import Observation
import SwiftUI
import TerminalCore
import VisorKit

@Observable
final class RexWorkspace {
  private(set) var session: String
  private(set) var block: String
  var failure: String?
  var switching = false
  @ObservationIgnored var screens: [String: Terminal] = [:]
  private(set) var acting: RexAction?
  @ObservationIgnored weak var host: TerminalHost?
  let client: VisorClient
  let list: RexList

  init(client: VisorClient, list: RexList, session: String, block: String) {
    self.client = client
    self.list = list
    self.session = session
    self.block = block
    list.noteActive(block)
  }

  var rex: RexSessions? { list.sessions }

  var current: RexSessions.Spot? { rex?.locate(block) }

  var title: String { current?.title ?? "Rex" }

  var note: String? { failure ?? list.failure }

  func highlighted(in window: RexSessions.Window) -> String? {
    window.panes.contains(where: { $0.id == block }) ? block : list.highlighted(in: window)
  }

  func keys(_ action: RexAction) -> String? {
    rex?.keys[action.keyName].map(RexKeys.display)
  }

  func load() async {
    await list.load(client)
  }

  func show(session: String, block: String, keepSwitching: Bool = false) {
    if !keepSwitching { switching = false }

    guard block != self.block || session != self.session else { return }

    do {
      try host?.show(RexConnection(client: client, session: session, block: block))
    } catch {
      failure = error.localizedDescription
      return
    }

    self.session = session
    self.block = block
    list.noteActive(block)
  }

  func reconcileAfterChange() -> Bool {
    if rex?.locate(block) != nil { return true }

    if let focused = rex?.focused(in: session) {
      show(session: session, block: focused, keepSwitching: switching)
      return true
    }

    for other in rex?.sessions ?? [] {
      if let focused = rex?.focused(in: other.id) {
        show(session: other.id, block: focused, keepSwitching: switching)
        return true
      }
    }

    return false
  }

  func paneEnded() {
    Task {
      await load()

      if rex?.locate(block) == nil, let focused = rex?.focused(in: session) {
        show(session: session, block: focused, keepSwitching: switching)
      }
    }
  }

  func run(_ action: RexAction) {
    let (session, block) = (self.session, self.block)

    perform(action) { client in try await RexConnection.act(client, session: session, block: block, action) }
  }

  func newWindow(in session: String) {
    let block = session == self.session ? self.block : nil

    perform(.command(.newTab)) { client in
      try await RexConnection.act(client, session: session, block: block, .command(.newTab))
    }
  }

  func startSession() {
    perform(nil) { try await RexConnection.startSession($0) }
  }

  func perform(
    _ action: RexAction?, _ call: @escaping (VisorClient) async throws -> (session: String, block: String)?
  ) {
    acting = action
    failure = nil

    Task {
      defer { acting = nil }

      do {
        let focus = try await call(client)

        await load()

        if let focus { show(session: focus.session, block: focus.block) }
      } catch is CancellationError {
        return
      } catch {
        failure = error.localizedDescription
      }
    }
  }
}

@Observable
final class LinkedRexLists {
  @ObservationIgnored private var lists: [String: RexList] = [:]
  private var byOrigin: [URL: [LinkedRex]] = [:]

  var all: [RexList] { Array(lists.values) }

  func list(for member: LinkMember) -> RexList {
    if let list = lists[member.url] { return list }

    let list = RexList()

    lists[member.url] = list

    return list
  }

  func hosts(seenFrom origin: URL?) -> [LinkedRex] { origin.flatMap { byOrigin[$0] } ?? [] }

  func keep(_ hosts: [LinkedRex], seenFrom origin: URL) { byOrigin[origin] = hosts }

  func forget() {
    lists = [:]
    byOrigin = [:]
  }
}
