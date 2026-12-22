extension HomeCard.Kind {
  public func needs(homeAssistant: Bool, servers: Bool?) -> String? {
    switch self {
    case .weather: homeAssistant ? nil : "Home Assistant"
    case .server, .containers: servers == false ? "Beszel" : nil
    default: nil
    }
  }
}

extension HomeGrid {
  public static func nextSystem(_ cards: [HomeCard], _ kind: HomeCard.Kind, systems: [String]) -> String? {
    let shown = cards.filter { $0.kind == .server }

    guard kind == .server, !shown.isEmpty else { return nil }

    let ids = Set(shown.map { $0.system ?? systems.first ?? "" })

    return systems.first { !ids.contains($0) }
  }
}
