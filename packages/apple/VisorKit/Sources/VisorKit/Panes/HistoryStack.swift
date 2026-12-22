public enum HistoryStepDirection: Sendable, Equatable {
  case back
  case forward
}

public enum HistorySnapshotSpot<Spot: Hashable>: Hashable {
  case spot(Spot)
  case pageSub(Spot, Int)
}

extension HistorySnapshotSpot: Sendable where Spot: Sendable {}

public struct HistoryStep<Spot: Hashable>: Equatable {
  public enum Action: Equatable {
    case pageBack
    case pageForward
    case spotBack(Spot)
    case spotForward(Spot)
  }

  public let from: HistorySnapshotSpot<Spot>
  public let to: HistorySnapshotSpot<Spot>
  public let action: Action
}

extension HistoryStep.Action: Sendable where Spot: Sendable {}
extension HistoryStep: Sendable where Spot: Sendable {}

public struct HistoryStack<Spot: Hashable> {
  public private(set) var back: [Spot] = []
  public private(set) var forward: [Spot] = []
  public private(set) var current: Spot?
  public private(set) var pageDepth = 0

  public init() {}

  public mutating func saw(_ spot: Spot) {
    guard spot != current else { return }

    if let current { back.append(current) }

    forward.removeAll()
    current = spot
    pageDepth = 0
  }

  public func plan(
    _ direction: HistoryStepDirection,
    fallbackSpot: Spot,
    pageCanGoBack: Bool = false,
    pageCanGoForward: Bool = false
  ) -> HistoryStep<Spot>? {
    let spot = current ?? fallbackSpot

    if let pageStep = pagePlan(
      direction, at: spot, canGoBack: pageCanGoBack, canGoForward: pageCanGoForward)
    {
      return pageStep
    }

    switch direction {
    case .back:
      guard let target = back.last else { return nil }

      return HistoryStep(from: .spot(spot), to: .spot(target), action: .spotBack(target))
    case .forward:
      guard let target = forward.last else { return nil }

      return HistoryStep(from: .spot(spot), to: .spot(target), action: .spotForward(target))
    }
  }

  @discardableResult
  public mutating func commit(_ step: HistoryStep<Spot>) -> Spot? {
    switch step.action {
    case .pageBack:
      pageDepth = max(pageDepth, 1) - 1
      return nil
    case .pageForward:
      pageDepth += 1
      return nil
    case .spotBack:
      guard let target = back.popLast() else { return nil }

      if let current { forward.append(current) }

      current = target
      pageDepth = 0
      return target
    case .spotForward:
      guard let target = forward.popLast() else { return nil }

      if let current { back.append(current) }

      current = target
      pageDepth = 0
      return target
    }
  }

  public mutating func forget() {
    back.removeAll()
    forward.removeAll()
    current = nil
    pageDepth = 0
  }

  private func pagePlan(
    _ direction: HistoryStepDirection, at spot: Spot, canGoBack: Bool, canGoForward: Bool
  ) -> HistoryStep<Spot>? {
    switch direction {
    case .back where canGoBack:
      let from = max(pageDepth, 1)

      return HistoryStep(
        from: .pageSub(spot, from),
        to: from == 1 ? .spot(spot) : .pageSub(spot, from - 1),
        action: .pageBack)
    case .forward where canGoForward:
      let from = pageDepth

      return HistoryStep(
        from: from == 0 ? .spot(spot) : .pageSub(spot, from),
        to: .pageSub(spot, from + 1),
        action: .pageForward)
    default:
      return nil
    }
  }
}

extension HistoryStack: Sendable where Spot: Sendable {}
