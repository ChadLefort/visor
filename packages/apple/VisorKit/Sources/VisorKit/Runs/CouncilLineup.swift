import Foundation

public struct CouncilSlot: Codable, Sendable, Hashable, Identifiable {
  public let id: String
  public var agent: String?
  public var model: ChosenModel?
  public var count = 1
  public var focus: String?
  public var task: String?

  init(id: String) { self.id = id }

  var withoutEmpty: CouncilSlot {
    var slot = self

    if agent?.isEmpty == true { slot.agent = nil }

    if focus?.isEmpty == true { slot.focus = nil }

    if task?.isEmpty == true { slot.task = nil }

    return slot
  }

  var trimmed: CouncilSlot {
    var slot = self

    slot.focus = focus?.trimmingCharacters(in: .whitespacesAndNewlines)
    slot.task = task?.trimmingCharacters(in: .whitespacesAndNewlines)

    return slot
  }
}

public struct CouncilLineup: Codable, Sendable, Hashable {
  public enum Part: String, CaseIterable, Sendable {
    case workers, reviewers

    public var role: CouncilMember.Role { self == .workers ? .worker : .reviewer }

    var limit: Int { Contract.shared.council.limits[rawValue] ?? 1 }

    func slotId(_ number: Int) -> String { "\(Contract.shared.council.slotPrefixes[rawValue] ?? "")\(number)" }
  }

  public let mode: String
  public private(set) var workers: [CouncilSlot]
  public private(set) var reviewers: [CouncilSlot]
  public private(set) var apply: CouncilSlot?
  public var digest: Bool

  public var makesChanges: Bool { mode == "changes" }
  public var modeLabel: String { Contract.shared.council.modes[mode] ?? mode }

  public var startLabel: String {
    let count = total(.workers)

    return "Start \(count) \(count == 1 ? "worker" : "workers")"
  }

  public private(set) subscript(part: Part) -> [CouncilSlot] {
    get { part == .workers ? workers : reviewers }
    set { if part == .workers { workers = newValue } else { reviewers = newValue } }
  }

  public func total(_ part: Part) -> Int { self[part].reduce(0) { $0 + $1.count } }

  public func canAdd(_ part: Part) -> Bool { total(part) < part.limit }

  public func copiesLimit(_ part: Part, _ id: String) -> Int {
    part.limit - self[part].filter { $0.id != id }.reduce(0) { $0 + $1.count }
  }

  func title(of slot: String) -> String? {
    if slot == apply?.id { return CouncilMember.Role.apply.title(1) }

    for part in Part.allCases {
      if let index = self[part].firstIndex(where: { $0.id == slot }) { return part.role.title(index + 1) }
    }

    return nil
  }

  public mutating func add(_ part: Part) {
    let used = Set((workers + reviewers + [apply].compactMap(\.self)).map(\.id))
    var number = self[part].count + 1

    while used.contains(part.slotId(number)) { number += 1 }

    self[part].append(CouncilSlot(id: part.slotId(number)))
  }

  public mutating func remove(_ part: Part, _ id: String) {
    if self[part].count > 1 { self[part].removeAll { $0.id == id } }
  }

  public mutating func change(_ part: Part, to slot: CouncilSlot) {
    self[part] = self[part].map { $0.id == slot.id ? slot.withoutEmpty : $0 }
  }

  public mutating func addApply() { apply = CouncilSlot(id: Contract.shared.council.applySlot) }

  public mutating func changeApply(to slot: CouncilSlot) {
    if apply != nil { apply = slot.withoutEmpty }
  }

  public mutating func removeApply() { apply = nil }

  var trimmed: CouncilLineup {
    var lineup = self

    lineup.workers = workers.map(\.trimmed)
    lineup.reviewers = reviewers.map(\.trimmed)
    lineup.apply = apply?.trimmed

    return lineup
  }
}

public struct CouncilEdit: ProposalEdit {
  public static let path = "council"

  public let id: String
  public var request: String
  public var lineup: CouncilLineup

  public init(_ proposal: CouncilProposal) {
    id = proposal.id
    request = proposal.request
    lineup = proposal.lineup
  }

  public init?(proposedIn snapshot: ConversationSnapshot) {
    guard let proposal = snapshot.council?.proposal else { return nil }

    self.init(proposal)
  }

  public var trimmed: CouncilEdit {
    var edit = self

    edit.request = request.trimmingCharacters(in: .whitespacesAndNewlines)
    edit.lineup = lineup.trimmed

    return edit
  }

  public var problem: String? { trimmed.request.isEmpty ? Contract.shared.council.needsRequest : nil }
}
