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

  static let projectDefault = "project"

  var id: String { chosen?.rawValue ?? Self.projectDefault }

  private var words: RuntimeWords? { Contract.shared.startRuntimes[id] }

  public var title: String { words?.label ?? id }
  public var detail: String { words?.description ?? "" }
  public var symbol: String { chosen?.symbol ?? "folder" }
}
