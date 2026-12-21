public enum RexHostFilter: String, CaseIterable, Sendable {
  case shownOnly
  case online
  case sessions

  public var label: String {
    switch self {
    case .shownOnly: "Only this instance"
    case .online: "Online"
    case .sessions: "Has sessions"
    }
  }

  public static func read(_ stored: String) -> Set<RexHostFilter> {
    Set(stored.split(separator: "\n").compactMap { RexHostFilter(rawValue: String($0)) })
  }

  public static func stored(_ chosen: Set<RexHostFilter>) -> String {
    chosen.map(\.rawValue).sorted().joined(separator: "\n")
  }

  public static func shown<Host>(
    _ hosts: [Host], chosen: Set<RexHostFilter>, reach: (Host) -> (online: Bool, sessions: Int)?
  ) -> [Host] {
    hosts.filter { host in
      guard let reach = reach(host) else { return true }

      return chosen.allSatisfy { $0.keeps(online: reach.online, sessions: reach.sessions) }
    }
  }

  private func keeps(online: Bool, sessions: Int) -> Bool {
    switch self {
    case .shownOnly: false
    case .online: online
    case .sessions: sessions > 0
    }
  }
}
