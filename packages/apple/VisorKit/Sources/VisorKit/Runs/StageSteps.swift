public struct StageStep: Sendable, Hashable, Identifiable {
  public enum State: Sendable, Hashable {
    case current(TicketStatus)
    case completed
    case skipped(reason: String?)
    case pending
  }

  public let stage: TicketStage
  public let state: State

  public var id: String { stage.id }

  public var isCurrent: Bool {
    if case .current = state { return true }

    return false
  }

  public var passed: Bool {
    switch state {
    case .completed, .skipped: true
    default: false
    }
  }
}

extension Ticket {
  public var stageSteps: [StageStep] {
    let results = standingResults

    return stages.map { stage in
      if stage.id == self.stage, status != .completed { return StageStep(stage: stage, state: .current(status)) }

      let outcomes = results.filter { $0.stage == stage.id }

      if outcomes.contains(where: \.completed) { return StageStep(stage: stage, state: .completed) }

      if let skipped = outcomes.last(where: \.skipped) {
        return StageStep(stage: stage, state: .skipped(reason: skipped.summary.isEmpty ? nil : skipped.summary))
      }

      return StageStep(stage: stage, state: .pending)
    }
  }

  public var stageStateLabel: String? {
    if let count = runsWaiting?.count, count > 0 { return count == 1 ? "1 run needs you" : "\(count) runs need you" }

    switch status {
    case .running: return nil
    case .waiting: return "Waiting for you"
    case .approval: return "Needs approval"
    case .stopped: return "Stopped"
    case .blocked: return "Blocked"
    case .completed: return "Completed"
    case .other(let raw): return raw
    }
  }

  // oxlint-disable-next-line visor/comments -- a stage the workflow no longer has stands before every stage, as JavaScript's `indexOf` finds it at -1
  private var standingResults: [StageResult] {
    guard let last = results.lastIndex(where: { $0.outcome == "returned" }), let target = results[last].returnedTo,
      !target.isEmpty
    else { return results }

    let order = { (stage: String) in self.stages.firstIndex { $0.id == stage } ?? -1 }
    let from = order(target)

    return results.enumerated().filter { index, result in index > last || order(result.stage) < from }.map(\.element)
  }
}
