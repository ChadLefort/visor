import Foundation

public struct Council: Decodable, Sendable, Hashable {
  public let proposal: CouncilProposal?
  public let runs: [CouncilRun]
}

public struct CouncilProposal: Decodable, Sendable, Hashable {
  public let id: String
  public let council: String
  public let request: String
  public let lineup: JSONValue
  public let workers: Int
  public let problems: [Problem]

  public struct Problem: Decodable, Sendable, Hashable {
    public let slot: String
    public let problem: String
  }

  private struct Shape: Decodable {
    struct Slot: Decodable { let count: Int }

    let workers: [Slot]
  }

  enum CodingKeys: String, CodingKey { case id, council, request, lineup, problems }

  public init(from decoder: any Decoder) throws {
    let container = try decoder.container(keyedBy: CodingKeys.self)

    id = try container.decode(String.self, forKey: .id)
    council = try container.decode(String.self, forKey: .council)
    request = try container.decode(String.self, forKey: .request)
    lineup = try container.decode(JSONValue.self, forKey: .lineup)
    workers = try container.decode(Shape.self, forKey: .lineup).workers.reduce(0) { $0 + $1.count }
    problems = try container.decode([Problem].self, forKey: .problems)
  }
}

public struct CouncilRun: Decodable, Sendable, Hashable, Identifiable {
  public enum Phase: String, OpenEnum, Sendable {
    case workers, reviewers, decide, apply, done, failed, stopped, other

    public init(unknown: String) { self = .other }
  }

  public let id: String
  public let council: String
  public let mode: String
  public let phase: Phase
  public let members: [CouncilMember]
  public let reviews: [Review]
  public let error: String?
  public let decision: Decision?

  public struct Review: Decodable, Sendable, Hashable, Identifiable {
    public let number: Int
    public let text: String

    public var id: Int { number }
  }

  public struct Decision: Decodable, Sendable, Hashable {
    public let choice: String
    public let worker: Int?
    public let state: String
    public let error: String?
  }

  public var makesChanges: Bool { mode == "changes" }

  public var working: Bool { [.workers, .reviewers, .decide, .apply].contains(phase) }

  public var roles: [CouncilMember.Role] { makesChanges ? [.worker, .reviewer, .apply] : [.worker, .reviewer] }

  public func members(_ role: CouncilMember.Role) -> [CouncilMember] { members.filter { $0.role == role } }

  public var changedWorkers: [CouncilMember] { members(.worker).filter { ($0.diff?.files ?? 0) > 0 } }

  public func roleLine(_ role: CouncilMember.Role) -> String {
    let shown = members(role)

    if working, shown.allSatisfy({ $0.state == .waiting }) {
      let phases: [CouncilMember.Role: Phase] = [.worker: .workers, .reviewer: .reviewers, .apply: .apply]
      let waits: [CouncilMember.Role: String] = [.reviewer: "wait for the workers", .apply: "wait for your pick"]

      return phase == phases[role] ? "starting" : (waits[role] ?? "starting")
    }

    return "\(shown.filter(\.state.settled).count) of \(shown.count) done"
  }

  public func landed(on branch: String) -> String? {
    guard let decision, decision.state != "failed" else { return nil }

    if decision.choice == "none" { return decision.state == "done" ? "Nothing was applied." : nil }

    let plan = decision.choice == "plan"
    let what = plan ? "The reviewers' plan" : "Worker \(decision.worker.map(String.init) ?? "")'s changes"

    return decision.state == "done"
      ? "\(what) landed on \(branch), uncommitted."
      : "\(what) \(plan ? "is" : "are") being applied to \(branch)."
  }
}

public struct CouncilMember: Decodable, Sendable, Hashable, Identifiable {
  public enum Role: String, OpenEnum, Sendable {
    case worker, reviewer, apply, other

    public init(unknown: String) { self = .other }

    public var heading: String { Contract.shared.council.headings[rawValue] ?? "Others" }
  }

  public enum State: String, OpenEnum, Sendable {
    case waiting, running, done, failed, stopped, other

    public init(unknown: String) { self = .other }

    public var settled: Bool { self == .done || self == .failed || self == .stopped }

    public var words: String { Contract.shared.council.states[rawValue] ?? "Unknown" }
  }

  public struct Diff: Decodable, Sendable, Hashable {
    public let added: Int
    public let removed: Int
    public let files: Int
  }

  public let agent: String?
  public let role: Role
  public let number: Int
  public let slot: String
  public let agentName: String?
  public let model: String?
  public let state: State
  public let error: String?
  public let turns: Int?
  public let tools: Int?
  public let tokens: Int?
  public let startedAt: Double?
  public let endedAt: Double?
  public let diff: Diff?

  public var id: String { "\(slot)-\(number)" }

  public var title: String {
    switch role {
    case .worker: "Worker \(number)"
    case .reviewer: "Reviewer \(number)"
    case .apply: "Apply"
    case .other: "Member \(number)"
    }
  }

  public var label: String { model?.split(separator: "/").last.map(String.init) ?? agentName ?? "General helper" }

  public func meta(now: Date) -> String {
    if let error { return error }

    let end = endedAt ?? now.timeIntervalSince1970 * 1000
    let seconds = startedAt.map { max(0, Int((end - $0) / 1000)) }

    return [
      turns.map { "\($0) \($0 == 1 ? "turn" : "turns")" },
      tools.map { "\($0) \($0 == 1 ? "tool" : "tools")" },
      tokens.map { "\(CouncilWords.compact($0)) tokens" },
      seconds.map { $0 < 60 ? "\($0)s" : "\($0 / 60)m \($0 % 60)s" },
    ]
    .compactMap(\.self).joined(separator: " · ")
  }
}

struct CouncilWords: Decodable, Sendable {
  let headings: [String: String]
  let states: [String: String]
  let choices: [String: String]

  static func compact(_ value: Int) -> String {
    value.formatted(
      .number.notation(.compactName).precision(.fractionLength(0...1)).locale(Locale(identifier: "en_US")))
  }
}

public struct CouncilPick: Encodable, Sendable, Hashable {
  public enum Choice: String, Encodable, Sendable, CaseIterable {
    case plan, worker, none

    public var label: String { Contract.shared.council.choices[rawValue] ?? rawValue }
  }

  public let choice: Choice
  public let worker: Int?

  public init(_ choice: Choice, worker: Int?) {
    self.choice = choice
    self.worker = choice == .worker ? worker : nil
  }
}

public struct CouncilReportNote: Decodable, Sendable, Hashable {
  public let run: String
  public let name: String
}

extension VisorClient {
  private static func councilPath(_ key: String, _ rest: String) -> String {
    conversationPath(key, "council/\(rest)")
  }

  private static func councilRunPath(_ key: String, _ run: String, _ action: String) -> String {
    councilPath(key, "runs/\(escape(run))/\(action)")
  }

  public func startCouncil(_ proposal: CouncilProposal, in key: String) async throws {
    try await send(
      Self.councilPath(key, "start"),
      ["id": .string(proposal.id), "request": .string(proposal.request), "lineup": proposal.lineup]
        as [String: JSONValue])
  }

  public func dismissCouncil(_ id: String, in key: String) async throws {
    try await send(Self.councilPath(key, "dismiss"), ["id": id])
  }

  public func stopCouncil(_ run: String, in key: String) async throws {
    try await send(Self.councilRunPath(key, run, "stop"))
  }

  public func applyCouncil(_ run: String, _ pick: CouncilPick, in key: String) async throws {
    try await send(Self.councilRunPath(key, run, "apply"), pick)
  }
}
