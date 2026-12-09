public enum Initials {
  public static func of(_ name: String) -> String {
    name.split(whereSeparator: { $0.isWhitespace || "._-".contains($0) }).prefix(2).compactMap(\.first)
      .map { $0.uppercased() }.joined()
  }
}
