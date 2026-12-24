struct AutoTheme: Decodable, Sendable {
  let id: String
  let dark: String
  let light: String
}

public enum ThemeChoice: Hashable, Sendable {
  case auto
  case picked(VisorTheme)

  public static var autoId: String { Contract.shared.autoTheme.id }
  static var defaultId: String { Contract.shared.defaultTheme }

  public init?(id: String, among themes: [VisorTheme]) {
    if id == Self.autoId {
      self = .auto
    } else if let theme = themes.first(where: { $0.id == id }) {
      self = .picked(theme)
    } else {
      return nil
    }
  }

  public var id: String {
    switch self {
    case .auto: Self.autoId
    case .picked(let theme): theme.id
    }
  }

  public var name: String {
    switch self {
    case .auto: "Auto"
    case .picked(let theme): theme.name
    }
  }

  public func theme(light: Bool) -> VisorTheme {
    switch self {
    case .auto:
      let id = light ? Contract.shared.autoTheme.light : Contract.shared.autoTheme.dark

      return VisorTheme.builtIn.first { $0.id == id } ?? .oneDark
    case .picked(let theme): return theme
    }
  }
}
