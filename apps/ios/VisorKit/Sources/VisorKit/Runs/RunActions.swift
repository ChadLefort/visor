import Foundation

extension Run {
  public var canCombine: Bool { canCarryOn && branch != nil }
}

extension Split {
  public var combinable: [Run] {
    let ready = runs.filter(\.canCombine)
    let first = ready.first { run in ready.count { $0.project == run.project } > 1 }

    guard let first else { return [] }

    return ready.filter { $0.project == first.project }
  }

  private static let addRun = "Add a run: "

  public static func addingRun(to draft: String) -> String {
    draft.hasPrefix(addRun) ? draft : addRun + draft
  }
}

public struct RunInstances: Decodable, Sendable, Hashable {
  public struct Instance: Decodable, Sendable, Hashable {
    public let url: String
    public let online: Bool
    public let repository: String
    public let canClone: Bool
  }

  public let instances: [Instance]

  static func status(_ answer: Instance?, clones: Bool) -> (status: String, pickable: Bool) {
    switch answer {
    case let answer? where !answer.online: ("Doesn't answer", false)
    case let answer? where answer.repository == "has": ("Has the repository", true)
    case let answer? where answer.repository == "missing":
      clones && answer.canClone ? ("Will clone it", true) : ("Doesn't have the repository", false)
    default: ("Can't tell", true)
    }
  }
}

public struct RunTarget: Sendable, Hashable, Identifiable {
  public let member: LinkMember
  public let status: String
  public let pickable: Bool

  public var id: String { member.url }

  public init(_ member: LinkMember, answer: RunInstances.Instance?) {
    self.member = member
    (status, pickable) = RunInstances.status(answer, clones: true)
  }
}

extension VisorClient {
  public func runInstances(project: String) async throws -> RunInstances {
    try await get(Self.path("/api/link/repository", ["project": project]))
  }

  public func moveRun(_ run: String, of key: String, to instance: String) async throws {
    try await send(Self.conversationPath(key, "runs/\(Self.escape(run))/move"), ["instance": instance])
  }

  public func combineRuns(_ runs: [String], of key: String, stopsAfter: String?) async throws {
    nonisolated struct Combine: Encodable {
      let runs: [String]
      let stopsAfter: String?
    }

    try await send(Self.conversationPath(key, "split/combine"), Combine(runs: runs, stopsAfter: stopsAfter))
  }
}
