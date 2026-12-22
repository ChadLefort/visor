import Foundation

extension WorkflowStage {
  public var reachable: Bool { !readOnly || kind == .runs }
}

extension [WorkflowStage] {
  public func index(of id: String) -> Int? { firstIndex { $0.id == id } }

  public func returnChoices(_ index: Int) -> [WorkflowStage] { self[..<index].filter(\.reachable) }

  public var firstRunning: WorkflowStage? { first(where: \.enabled) ?? first }

  public var lanes: [String?] {
    let first = firstIndex(where: \.enabled) ?? -1
    let split = firstIndex { $0.inSplitLane }

    return indices.map { index in
      if self[index].inSplitLane { return "split" }

      guard let split else { return nil }

      return index > first && index < split ? "here" : nil
    }
  }

  public var steps: [Int] {
    let lanes = lanes
    let split = indices.filter { lanes[$0] == "split" }

    guard let last = split.last else { return indices.map { $0 + 1 } }

    let first = firstIndex(where: \.enabled) ?? 0
    let here = indices.filter { lanes[$0] == "here" }
    let after = first + 1 + Swift.max(here.count, split.count)

    return indices.map { index in
      if let at = here.firstIndex(of: index) { return first + 2 + at }

      if let at = split.firstIndex(of: index) { return first + 2 + at }

      return index <= first ? index + 1 : after + index - last
    }
  }

  public func adding() -> (stages: [WorkflowStage], id: String) {
    let stage = WorkflowStage(id: freeId(), name: freeName("New stage"))

    return (self + [stage], stage.id)
  }

  public func duplicating(_ id: String) -> (stages: [WorkflowStage], id: String) {
    guard let at = index(of: id), !self[at].inSplitLane else { return (self, id) }

    var copy = self[at]

    copy.id = freeId()
    copy.name = freeName("\(copy.label) copy")
    copy.position = nil

    var next = self

    next.insert(copy, at: at + 1)

    return (next, copy.id)
  }

  public func removing(_ id: String) -> [WorkflowStage] {
    guard let at = index(of: id), !self[at].inSplitLane else { return self }

    return filter { $0.id != id }.map { stage in
      var stage = stage

      stage.returnsTo.removeAll { $0 == id }

      if stage.handsBackAfter == id { stage.handsBackAfter = nil }

      return stage
    }
  }

  public func canMove(_ id: String, by step: Int) -> Bool {
    guard let from = index(of: id), indices.contains(from + step) else { return false }

    return !self[from].inSplitLane || self[from + step].inSplitLane
  }

  public func moving(_ id: String, by step: Int) -> [WorkflowStage] {
    guard canMove(id, by: step), let from = index(of: id) else { return self }

    var rest = self
    let stage = rest.remove(at: from)
    var into = from + step

    if !stage.inSplitLane, self[into].inSplitLane {
      let lane = indices.filter { self[$0].inSplitLane && $0 != from }

      into = step == 1 ? (lane.last ?? into) : (lane.first ?? into)
    }

    rest.insert(stage, at: Swift.min(into, rest.count))

    return rest.keepingReturns()
  }

  public func canPlace(_ id: String, after: String) -> Bool {
    guard let moving = first(where: { $0.id == id }), id != after else { return false }

    let rest = filter { $0.id != id }

    guard let at = rest.index(of: after) else { return false }

    if moving.inSplitLane { return rest[at].inSplitLane }

    return !(rest[at].inSplitLane && rest.indices.contains(at + 1) && rest[at + 1].inSplitLane)
  }

  public func placing(_ id: String, after: String) -> [WorkflowStage] {
    guard canPlace(id, after: after), let moving = first(where: { $0.id == id }) else { return self }

    var rest = filter { $0.id != id }

    rest.insert(moving, at: (rest.index(of: after) ?? rest.count - 1) + 1)

    return rest.keepingReturns()
  }

  public func settingReturn(_ id: String, to target: String, _ on: Bool) -> [WorkflowStage] {
    guard let at = index(of: id) else { return self }

    var next = self

    next[at].returnsTo = returnChoices(at).map(\.id).filter {
      $0 == target ? on : self[at].returnsTo.contains($0)
    }

    return next
  }

  public func settingKind(_ id: String, _ kind: WorkflowStage.Kind?) -> [WorkflowStage] {
    changing(id) { stage in
      stage.kind = kind

      if kind != nil { stage.council = nil }

      if kind != .runs { stage.handsBackAfter = nil }
    }
    .keepingReturns()
  }

  public func changing(_ id: String, _ change: (inout WorkflowStage) -> Void) -> [WorkflowStage] {
    guard let at = index(of: id) else { return self }

    var next = self

    change(&next[at])

    if next[at].requiresApproval == false { next[at].requiresApproval = nil }

    return next.keepingReturns()
  }

  func keepingReturns() -> [WorkflowStage] {
    indices.map { index in
      let earlier = Set(returnChoices(index).map(\.id))
      var stage = self[index]

      stage.returnsTo.removeAll { !earlier.contains($0) }

      return stage
    }
  }

  private func freeId() -> String {
    let letters = [Character]("abcdefghijklmnopqrstuvwxyz0123456789")

    while true {
      let id = "stage-" + String((0..<8).compactMap { _ in letters.randomElement() })

      if index(of: id) == nil { return id }
    }
  }

  private func freeName(_ name: String) -> String {
    let taken = Set(map { $0.name.trimmingCharacters(in: .whitespaces).lowercased() })

    for count in 1... {
      let candidate = count == 1 ? name : "\(name) \(count)"

      if !taken.contains(candidate.lowercased()) { return candidate }
    }

    return name
  }
}
