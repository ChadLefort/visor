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

  public var title: String { words?.label ?? "" }
  public var detail: String { words?.description ?? "" }
  public var symbol: String { chosen?.symbol ?? "folder" }

  /// The runtimes to offer, given what's installed, or nil while that isn't known.
  public static func offered(_ tools: VmTools?) -> [Self] {
    allCases.filter { tools?.vm != false || $0.words?.needsVm != true }
  }
}
