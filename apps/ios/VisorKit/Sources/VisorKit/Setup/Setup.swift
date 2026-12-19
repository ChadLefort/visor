import Foundation

public struct ToolCheck: Decodable, Sendable, Hashable, Identifiable {
  public let tool: String
  public let installed: Bool
  public let signedIn: Bool?
  public let version: String?
  public let fix: String?
  public let bundled: Bool?
  public let linkable: Bool?

  public var id: String { tool }

  public var ready: Bool { installed && signedIn != false }
}

public struct LinkedTool: Decodable, Sendable, Hashable {
  public struct PathLine: Decodable, Sendable, Hashable {
    public let line: String
    public let profile: String
  }

  public let path: String
  public let addToPath: PathLine?
}

public struct SkillCheck: Decodable, Sendable, Hashable, Identifiable {
  public let name: String
  public let description: String
  public let installed: Bool
  public let error: String?

  public var id: String { name }
}

public struct SkillChecks: Decodable, Sendable, Hashable {
  public let folder: String
  public let skills: [SkillCheck]
}

public enum SetupProgress {
  private static let complete = "setupComplete"
  private static let rerun = "setupRerun"

  public static func unfinished(_ snapshot: SettingsSnapshot) -> Bool { snapshot.settings[complete]?.bool == false }

  public static func rerunning(_ snapshot: SettingsSnapshot) -> Bool { snapshot.settings[rerun]?.bool == true }

  static func marked(_ snapshot: SettingsSnapshot, done: Bool) -> SettingsUpdate {
    var settings = snapshot.settings

    settings[complete] = .bool(done)
    settings[rerun] = .bool(!done)

    return SettingsUpdate(settings: settings, revision: snapshot.revision)
  }
}

extension VisorClient {
  public func setupTools() async throws -> [ToolCheck] { try await get("/api/setup/tools") }

  public func linkSetupTool(_ tool: String) async throws -> LinkedTool {
    try await post("/api/setup/tools/link", ["tool": tool])
  }

  public func setupSkills() async throws -> SkillChecks { try await get("/api/setup/skills") }

  public func installSetupSkills(_ names: [String]) async throws -> SkillChecks {
    try await post("/api/setup/skills/install", ["names": names])
  }

  public func refreshSetup() async throws {
    nonisolated struct Answer: Decodable { let ok: Bool }

    _ = try await post("/api/setup/refresh", as: Answer.self)
  }

  public func markSetup(done: Bool, in snapshot: SettingsSnapshot) async throws -> SettingsSnapshot {
    try await save(SetupProgress.marked(snapshot, done: done))
  }
}

public struct SetupStepWords: Decodable, Sendable, Hashable, Identifiable {
  public let id: String
  public let title: String
  public let hint: String
  public let heading: String
  public let lead: String
  public let skip: String?

  public static var all: [SetupStepWords] { Contract.shared.setupSteps }
}
