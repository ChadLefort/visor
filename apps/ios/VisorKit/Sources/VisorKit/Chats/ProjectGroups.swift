import Foundation

public enum ProjectGroups {
  public struct Group<Chat>: Identifiable {
    public let project: Project
    public let known: Bool
    public let chats: [Chat]

    public var id: String { project.path }
  }

  public static func repositoryName(_ path: String) -> String {
    path.split(separator: "/").last.map(String.init) ?? path
  }

  public static func tone(_ color: String?) -> String {
    guard let color, color != "default" else { return "muted" }

    return color
  }

  public static func make<Chat>(
    projects: [Project], chats: [Chat], repository: (Chat) -> String?, pinned: [String], elsewhere: [String]
  ) -> (groups: [Group<Chat>], general: [Chat]) {
    let known = Set(projects.map(\.path))
    var seen = Set<String>()
    let directories = (chats.compactMap(repository) + elsewhere)
      .filter { !known.contains($0) && seen.insert($0).inserted }
      .map(Project.init(path:))
    let order = { (project: Project) in pinned.firstIndex(of: project.path) ?? pinned.count }
    let led = projects.enumerated().sorted { (order($0.element), $0.offset) < (order($1.element), $1.offset) }.map(
      \.element)

    return (
      (led + directories).map { project in
        Group(
          project: project, known: known.contains(project.path),
          chats: chats.filter { repository($0) == project.path })
      },
      chats.filter { repository($0) == nil }
    )
  }
}
