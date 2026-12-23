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

  private var projectWords: RuntimeWords? { Contract.shared.startRuntimes[Self.projectDefault] }

  public var title: String { chosen?.title ?? projectWords?.label ?? "" }
  public var detail: String { chosen?.detail ?? projectWords?.description ?? "" }
  public var symbol: String { chosen?.symbol ?? "folder" }
}
