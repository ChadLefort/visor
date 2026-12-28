import Foundation

public struct ToolCheck: Decodable, Sendable, Hashable, Identifiable {
  public let tool: String
  public let installed: Bool
  public let signedIn: Bool?
  public let version: String?
  public let fix: String?
  public let note: String?
  public let bundled: Bool?
  public let linkable: Bool?

  public var id: String { tool }

  public var ready: Bool { installed && signedIn != false }

  public var copy: SetupToolCopy { Contract.shared.setupTools[tool] ?? SetupToolCopy(name: tool) }
}

public struct SetupToolCopy: Decodable, Sendable, Hashable {
  public let name: String
  public var purpose: String?
  public var optional: String?
}

extension [ToolCheck] {
  public var needed: [ToolCheck] { filter { $0.copy.optional == nil } }

  public var neededText: String {
    SetupWords.shared.neededTools
      .replacing("{ready}", with: "\(needed.filter(\.ready).count)")
      .replacing("{total}", with: "\(needed.count)")
  }
}

public struct LinkedTool: Decodable, Sendable, Hashable {
  public struct PathLine: Decodable, Sendable, Hashable {
    public let line: String
    public let profile: String
  }

  public let path: String
  public let addToPath: PathLine?
  public let skill: String?
}

public struct MacPermissionInfo: Decodable, Sendable, Hashable, Identifiable {
  public let id: String
  public let name: String
  public let list: String
  public let purpose: String
  public let pane: String
  public let addByHand: Bool

  public static var all: [MacPermissionInfo] { Contract.shared.macPermissions }
}

public struct PermissionCheck: Decodable, Sendable, Hashable {
  public let permission: String
  public let granted: Bool?
}

public struct SkillCheck: Decodable, Sendable, Hashable, Identifiable {
  public enum Status: String, OpenEnum, Sendable, CaseIterable {
    case current, outdated, modified, missing, linked, foreign, unreadable, unknown

    public init(unknown: String) { self = .unknown }
  }

  public let name: String
  public let description: String
  public let installed: Bool
  public let status: Status?
  public let cliName: String?
  public let error: String?

  public var isBlocked: Bool { status == .unreadable || (status == .foreign && !installed) }

  public var id: String { name }
}

public struct SkillChecks: Decodable, Sendable, Hashable {
  public let folder: String
  public let skills: [SkillCheck]
}

public enum SetupProgress {
  fileprivate static let complete = "setupComplete"
  fileprivate static let rerun = "setupRerun"

  public static func unfinished(_ snapshot: SettingsSnapshot) -> Bool { snapshot.settings[complete]?.bool == false }

  public static func rerunning(_ snapshot: SettingsSnapshot) -> Bool { snapshot.settings[rerun]?.bool == true }
}

extension VisorClient {
  public func setupTools() async throws -> [ToolCheck] { try await get("/api/setup/tools") }

  public func linkSetupTool(_ tool: String) async throws -> LinkedTool {
    try await post("/api/setup/tools/link", ["tool": tool])
  }

  public func setupPermissions() async throws -> [PermissionCheck] { try await get("/api/setup/permissions") }

  public func setupSkills() async throws -> SkillChecks { try await get("/api/setup/skills") }

  public func installSetupSkills(_ names: [String], replacing: Bool = false) async throws -> SkillChecks {
    nonisolated struct Install: Encodable {
      let names: [String]
      let force: Bool
    }

    return try await post("/api/setup/skills/install", Install(names: names, force: replacing))
  }

  public func refreshSetup() async throws {
    nonisolated struct Answer: Decodable { let ok: Bool }

    _ = try await post("/api/setup/refresh", as: Answer.self)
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

public struct SetupWords: Decodable, Sendable {
  public struct Onward: Decodable, Sendable {
    public let next: String
    public let withoutModel: String
    let installSkills: String

    public func skills(_ count: Int) -> String {
      count == 0 ? next : installSkills.replacing("{count}", with: "\(count)")
    }
  }

  public struct Ready: Decodable, Sendable {
    public let noModel: String
    public let noProjects: String
    public let start: String
    public let modes: String
    let first: String
    let firstWithJira: String

    public func first(jiraBoard: Bool) -> String { jiraBoard ? firstWithJira : first }
  }

  public let onward: Onward
  public let ready: Ready
  public let linkCli: String
  let neededTools: String
  private let skillsFolder: [String]

  public func skills(goInto folder: String) -> String { skillsFolder.joined(separator: folder) }

  public static var shared: SetupWords { Contract.shared.setupWords }
}

public enum SetupService {
  public static func mark(done: Bool) -> Mutation<SettingsSnapshot> {
    SettingsService.change([SetupProgress.complete: .bool(done), SetupProgress.rerun: .bool(!done)])
  }
}
