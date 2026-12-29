import Foundation

public struct ProjectRules: Decodable, Sendable {
  public struct Icon: Decodable, Sendable, Identifiable {
    public let id: String
    public let label: String
  }

  public let colors: [String]
  public let icons: [Icon]
  public let nameLength: Int
  public let addedAtOnce: Int

  public static var server: ProjectRules { Contract.shared.projects }

  // oxlint-disable-next-line visor/comments -- favicon loading happens in the view layer
  /// `auto` draws the project's favicon, and this until it loads.
  public static func symbol(_ icon: String) -> String? {
    switch icon {
    case "auto", "folder": "folder"
    case "code": "chevron.left.forwardslash.chevron.right"
    case "globe": "globe"
    case "terminal": "apple.terminal"
    case "book": "book"
    default: nil
    }
  }
}

public struct ProjectEdit: Encodable, Sendable, Equatable {
  public let project: Project
  public var name: String
  public var color: String
  public var icon: String
  public var worktreeFolder: String
  public var workflow: String?
  public var memoryBudget: Int?
  public var vm: String?

  public init(_ project: Project) {
    self.project = project
    name = project.name
    color = project.color ?? "default"
    icon = project.icon ?? "auto"
    worktreeFolder = project.worktreeFolder ?? ""
    workflow = project.workflow
    memoryBudget = project.memoryBudget
    vm = project.vm
  }

  public var isReady: Bool {
    let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)

    return !trimmed.isEmpty && trimmed.utf16.count <= ProjectRules.server.nameLength && self != Self(project)
  }

  public var preview: Project {
    Project(
      path: project.path, name: name, color: color, icon: icon, iconVersion: project.iconVersion,
      workflow: workflow, worktreeFolder: project.worktreeFolder, memoryBudget: memoryBudget,
      vm: vm)
  }

  private var trimmedFolder: String? {
    let trimmed = worktreeFolder.trimmingCharacters(in: .whitespacesAndNewlines)

    return trimmed.isEmpty ? nil : trimmed
  }

  enum CodingKeys: String, CodingKey {
    case path, name, color, icon, worktreeFolder, workflow, memoryBudget, vm
  }

  public func encode(to encoder: any Encoder) throws {
    var container = encoder.container(keyedBy: CodingKeys.self)

    try container.encode(project.path, forKey: .path)
    try container.encode(name.trimmingCharacters(in: .whitespacesAndNewlines), forKey: .name)
    try container.encode(color, forKey: .color)
    try container.encode(icon, forKey: .icon)
    try container.encodeIfPresent(trimmedFolder, forKey: .worktreeFolder)
    try container.encodeIfPresent(workflow, forKey: .workflow)
    try container.encodeIfPresent(memoryBudget, forKey: .memoryBudget)
    if vm != project.vm { try container.encode(vm, forKey: .vm) }
  }
}

extension VisorClient {
  public func edit(_ project: ProjectEdit) async throws {
    try await send("/api/projects/edit", project)
  }

  public static func projectIconPath(_ project: Project, version: String) -> String {
    path("/api/projects/icon", ["project": project.path, "v": version])
  }
}
