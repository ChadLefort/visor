import Foundation

public struct ProjectRules: Decodable, Sendable {
  public struct Icon: Decodable, Sendable, Identifiable {
    public let id: String
    public let label: String
  }

  public let colors: [String]
  public let icons: [Icon]
  public let nameLength: Int

  public static var server: ProjectRules { Contract.shared.projects }
}

// oxlint-disable-next-line visor/comments
// The server's edit replaces the worktree directory and workflow too, so they go back unchanged.
public struct ProjectEdit: Encodable, Sendable, Equatable {
  public let project: Project
  public var name: String
  public var color: String
  public var icon: String

  public init(_ project: Project) {
    self.project = project
    name = project.name
    color = project.color ?? "default"
    icon = project.icon ?? "auto"
  }

  public var isReady: Bool {
    let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)

    return !trimmed.isEmpty && trimmed.utf16.count <= ProjectRules.server.nameLength && self != Self(project)
  }

  public var preview: Project {
    Project(
      path: project.path, name: name, color: color, icon: icon, iconVersion: project.iconVersion,
      workflow: project.workflow, worktreeFolder: project.worktreeFolder)
  }

  enum CodingKeys: String, CodingKey {
    case path, name, color, icon, worktreeFolder, workflow
  }

  public func encode(to encoder: any Encoder) throws {
    var container = encoder.container(keyedBy: CodingKeys.self)

    try container.encode(project.path, forKey: .path)
    try container.encode(name.trimmingCharacters(in: .whitespacesAndNewlines), forKey: .name)
    try container.encode(color, forKey: .color)
    try container.encode(icon, forKey: .icon)
    try container.encodeIfPresent(project.worktreeFolder, forKey: .worktreeFolder)
    try container.encodeIfPresent(project.workflow, forKey: .workflow)
  }
}

extension VisorClient {
  public func edit(_ project: ProjectEdit) async throws {
    try await send("/api/projects/edit", project)
  }
}
