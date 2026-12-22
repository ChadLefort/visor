import Foundation

public struct RunStanding: Sendable, Hashable {
  public let status: TicketStatus
  public let asks: Bool
  public let done: Bool

  init(status: TicketStatus, asks: Bool = false, done: Bool = false) {
    self.status = status
    self.asks = asks
    self.done = done
  }

  init(_ state: RunState) {
    self.init(status: state.status, asks: state == .waiting, done: state == .handedBack)
  }
}

extension Ticket.RunRow {
  public var mark: RunStanding { RunStanding(state) }
}

extension Ticket {
  public var chatMark: RunStanding? {
    if status == .running { return RunStanding(status: .running) }

    if asksOwner { return RunStanding(status: .waiting, asks: true) }

    return unseenCompletion == true ? RunStanding(status: .completed, done: true) : nil
  }

  public var answeredMark: RunStanding {
    status == .waiting ? RunStanding(status: .completed, done: true) : RunStanding(status: status)
  }

  private var asksOwner: Bool { remoteWaiting != nil || runsWaiting?.isEmpty == false || question != nil }

  public var runMark: RunStanding {
    if let state = runOf?.state, [.handedBack, .stopped, .failed].contains(state) { return RunStanding(state) }

    if question != nil { return RunStanding(status: .waiting, asks: true) }

    return status == .waiting && isChat ? RunStanding(status: .completed, done: true) : RunStanding(status: status)
  }

  public func unfoldsRuns(_ runs: [Ticket], chosen: Bool?, open: String?) -> Bool {
    chosen ?? (runsWaiting?.isEmpty == false || runs.contains { $0.key == open })
  }
}

extension Dashboard {
  public func runs(of key: String) -> [Ticket] {
    conversations.filter { $0.runOf?.key == key && !$0.isArchived }.sorted { $0.createdAt < $1.createdAt }
  }

  public func withOrchestrators(_ found: [Ticket]) -> [Ticket] {
    var listed: Set<String> = []

    return found.map { item in
      item.runOf.flatMap { conversation($0.key) }.flatMap { $0.isArchived ? nil : $0 } ?? item
    }
    .filter { listed.insert($0.key).inserted }
  }

  public func runsFolded(under shown: Set<String>) -> Set<String> {
    let listed = shown.filter { conversation($0)?.isArchived == false }

    return Set(
      conversations.filter { item in !item.isArchived && item.runOf.map { listed.contains($0.key) } == true }
        .map(\.key))
  }
}
