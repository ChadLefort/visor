import Foundation

public struct ProjectFileList: Decodable, Sendable, Hashable {
  public struct File: Decodable, Sendable, Hashable, Identifiable {
    public let path: String
    public let picked: Bool
    public let production: Bool?

    public var id: String { path }
  }

  public let files: [File]
  public let more: Bool?

  public var picked: Set<String> { Set(files.filter(\.picked).map(\.path)) }
}

extension RunsIn {
  public struct Asks: Decodable, Sendable, Hashable {
    public let project: String
    public let place: Bool
    public let files: Bool

    private enum CodingKeys: String, CodingKey {
      case project, files
      case place = "where"
    }
  }

  public var savable: [Choice] { choices.filter { $0.vm != Contract.shared.vms.fresh } }

  public func asksForFiles(in vm: String?) -> Bool {
    asks?.files == true && choices.contains { $0.vm == vm && $0.copies == true }
  }

  public func asksAtStart(in vm: String?) -> Bool { asks?.place == true || asksForFiles(in: vm) }

  public func suggested(_ picked: Pick?) -> String? {
    let place = picked.flatMap { picked in savable.first { $0.vm == picked.vm } } ?? savable.first { $0.vm != nil }

    return place?.vm
  }

  public static func afterAnswer(_ picked: String?, project: String?) -> String? {
    picked == Contract.shared.vms.fresh && project != nil ? picked : project
  }
}

extension VmsService {
  public static func runsIn(todo: OwnerTodo) -> Query<RunsIn> {
    .get(
      root.appending("runs-in", "todo", todo.id, "\(todo.revision)"), VisorClient.todoPath(todo, "runs-in"),
      fresh: Contract.shared.queryTiming.servers.fresh)
  }

  public static func setUp(_ project: String, place: RunsIn.Pick? = nil, files: [String]? = nil) -> Mutation<Void> {
    nonisolated struct Setup: Encodable {
      let path: String
      let vm: RunsIn.Pick?
      let files: [String]?
    }

    return Mutation { try await $0.send("/api/projects/setup", Setup(path: project, vm: place, files: files)) }
      .invalidating(root)
  }
}

extension VisorClient {
  public func projectFiles(_ project: String) async throws -> ProjectFileList {
    try await get(Self.path("/api/projects/files", ["path": project]))
  }
}
