import Foundation

public struct InstructionsFile: Decodable, Sendable, Hashable, Identifiable {
  public enum State: String, OpenEnum, Sendable, CaseIterable {
    case ready, missing, unreadable, unknown

    public init(unknown: String) { self = .unknown }
  }

  public let name: String
  public let path: String
  public let target: String?
  public let state: State
  public let writable: Bool
  public let text: String
  public let loaded: String?

  public var id: String { path }
}

public struct DefinitionFile: Decodable, Sendable, Hashable, Identifiable {
  public struct Look: Decodable, Sendable, Hashable {
    public let description: String?
    public let icon: String?
    public let color: String?
    public let model: String?
    public let thinking: String?
    public let enabled: Bool?
    let lineup: CouncilLineup?
  }

  public let scope: String
  public let folder: String
  public let name: String
  public let path: String
  public let target: String?
  public let writable: Bool
  public let text: String
  public let look: Look?
  public let error: String?
  public let file: String?
  public let replaced: Bool?
  public let replaces: Bool?

  public var id: String { path }
  public var off: Bool { look?.enabled == false }
}

public struct DefinitionFiles: Decodable, Sendable, Hashable {
  public struct Limit: Decodable, Sendable, Hashable {
    public let path: String
    public let problem: String
  }

  public let files: [DefinitionFile]
  public let limits: [Limit]?
}

public enum DefinitionKind: String, Sendable, Hashable, CaseIterable {
  case subagent, council

  var path: String { self == .subagent ? "/api/subagent-files" : "/api/council-files" }

  func template(_ name: String) -> String {
    "---\ndescription: What \(name) is for, so agents know when to start it.\n---\n\nHow \(name) should work.\n"
  }
}

extension VisorClient {
  public func instructions(project: String?) async throws -> [InstructionsFile] {
    guard let project else { return try await get("/api/instructions") }

    return [try await get(Self.path("/api/project-instructions", ["project": project]))]
  }

  public func saveInstructions(_ text: String, project: String?) async throws -> InstructionsFile {
    nonisolated struct Global: Encodable {
      let name = "AGENTS.md"
      let text: String
    }
    nonisolated struct Project: Encodable {
      let project: String
      let text: String
    }

    guard let project else { return try await post("/api/instructions", Global(text: text)) }

    return try await post("/api/project-instructions", Project(project: project, text: text))
  }

  public func definitions(_ kind: DefinitionKind, project: String?) async throws -> DefinitionFiles {
    let path = project.map { Self.path(kind.path, ["project": $0]) } ?? kind.path

    return try await get(path)
  }

  public func saveDefinition(
    _ kind: DefinitionKind, _ file: DefinitionFile, text: String, project: String?
  )
    async throws -> DefinitionFile
  {
    try await post(kind.path, place(kind, file, project).merging(["text": .string(text)]) { $1 })
  }

  public func createDefinition(
    _ kind: DefinitionKind, named name: String, project: String?
  ) async throws
    -> DefinitionFile
  {
    var body: [String: JSONValue] = ["name": .string(name)]

    if kind == .subagent {
      body["folder"] = .string("visor")
      body["text"] = .string(kind.template(name))
    }

    if let project { body["project"] = .string(project) }

    return try await post(kind.path + "/create", body)
  }

  public func renameDefinition(
    _ kind: DefinitionKind, _ file: DefinitionFile, to name: String, project: String?
  )
    async throws -> DefinitionFile
  {
    try await post(kind.path + "/rename", place(kind, file, project).merging(["to": .string(name)]) { $1 })
  }

  public func removeDefinition(_ kind: DefinitionKind, _ file: DefinitionFile, project: String?) async throws {
    try await send(kind.path + "/remove", place(kind, file, project))
  }

  private func place(_ kind: DefinitionKind, _ file: DefinitionFile, _ project: String?) -> [String: JSONValue] {
    var place: [String: JSONValue] = ["folder": .string(file.folder)]

    place[kind == .subagent ? "name" : "file"] = .string(kind == .subagent ? file.name : file.file ?? file.name)

    if let project { place["project"] = .string(project) }

    return place
  }
}
