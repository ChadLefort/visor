public enum StartRuntime: Hashable, Sendable, CaseIterable {
  case project
  case on(WorkspaceRuntime)

  public static let allCases = [project] + WorkspaceRuntime.allCases.map(on)

  public var chosen: WorkspaceRuntime? {
    switch self {
    case .project: nil
    case .on(let runtime): runtime
    }
  }

  public var title: String { chosen?.title ?? "Project default" }
  public var detail: String { chosen?.detail ?? "Where the project's own chats run" }
  public var symbol: String { chosen?.symbol ?? "folder" }
}
