import Foundation

extension Split {
  public static func addingRun(to draft: String) -> String {
    let addRun = Contract.shared.runs.addRun

    return draft.hasPrefix(addRun) ? draft : addRun + draft
  }
}

public struct InstanceVerdict: Decodable, Sendable, Hashable {
  public let status: String
  public let pickable: Bool

  static var unasked: InstanceVerdict { Contract.shared.runs.unasked }
}

public struct RunInstances: Decodable, Sendable, Hashable {
  public struct Instance: Decodable, Sendable, Hashable {
    public let url: String
    let run: InstanceVerdict?
    let todo: InstanceVerdict?
    public let start: Start?
  }

  public struct Start: Decodable, Sendable, Hashable {
    let state: String
    public let text: String

    public var blocked: Bool { state == "blocked" }
  }

  public let instances: [Instance]
}

public struct RunTarget: Sendable, Hashable, Identifiable {
  public static var here: String { Contract.shared.runs.here }

  public let member: LinkMember
  public let status: String
  public let pickable: Bool

  public var id: String { member.url }

  public init(_ member: LinkMember, answer: RunInstances.Instance?) {
    let verdict = answer?.run ?? .unasked

    self.member = member
    status = verdict.status
    pickable = verdict.pickable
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
