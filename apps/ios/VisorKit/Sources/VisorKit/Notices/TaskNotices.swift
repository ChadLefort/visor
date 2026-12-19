import Foundation

public struct TaskNotice: Decodable, Sendable, Hashable, Identifiable {
  public struct Target: Decodable, Sendable, Hashable {
    public let ticket: String
  }

  public let id: String
  public let title: String
  public let detail: String
  public let target: Target
  public let status: TicketStatus

  private init(_ ticket: Ticket, id: String, state: String, detail: String? = nil) {
    let detail = detail ?? ticket.summary

    self.id = id
    target = Target(ticket: ticket.key)
    status = ticket.status

    if JiraKey.matches(ticket.key) {
      title = "\(ticket.key) · \(state)"
      self.detail = detail
    } else {
      title = ticket.summary
      self.detail = detail == ticket.summary ? state : "\(state): \(detail)"
    }
  }

  private init?(_ ticket: Ticket) {
    let step = "\(ticket.stage):\(ticket.results.count)"
    let decides = ticket.status == .approval || ticket.status == .blocked

    if let waiting = ticket.runsWaiting, let run = waiting.first, !decides {
      let runs = waiting.map { "\($0.key):\($0.kind):\($0.since ?? "")" }.joined(separator: ",")
      let words = Contract.shared.runs.waiting[run.kind] ?? run.kind

      self.init(ticket, id: "\(ticket.key):runs:\(runs)", state: "Waiting for you", detail: "\(run.summary) \(words)")

      return
    }

    switch ticket.status {
    case .approval: self.init(ticket, id: "\(ticket.key):approval:\(step)", state: "Ready for \(ticket.stageName)")
    case .blocked: self.init(ticket, id: "\(ticket.key):blocked:\(step)", state: "Blocked", detail: ticket.blocker)
    case .waiting:
      self.init(
        ticket, id: "\(ticket.key):waiting:\(step):\(ticket.updatedAt)", state: "Waiting for you",
        detail: ticket.question)
    case .completed: self.init(ticket, id: "\(ticket.key):completed", state: "Completed")
    default: return nil
    }
  }

  static func pending(_ tickets: [Ticket], cleared: Set<String>, now: Date) -> [TaskNotice] {
    tickets.compactMap { ticket in
      let snoozed = ticket.snoozedUntil.flatMap(ISO8601.date).map { $0 > now } ?? false

      guard !snoozed, !ticket.isArchived, ticket.runOf == nil else { return nil }

      return TaskNotice(ticket)
    }
    .filter { !cleared.contains($0.id) }
  }
}

extension Dashboard {
  public func notices(clearing cleared: Set<String> = [], now: Date = .now) -> [TaskNotice] {
    TaskNotice.pending(tickets, cleared: cleared.union(clearedNotices ?? []), now: now)
  }
}

extension VisorClient {
  public func clearNotices(_ ids: [String]) async throws -> [String] {
    try await post("/api/notifications/clear", ["ids": ids])
  }
}
