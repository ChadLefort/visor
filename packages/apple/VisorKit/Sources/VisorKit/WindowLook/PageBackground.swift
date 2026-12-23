public enum PageBackground: String, CaseIterable, Sendable {
  case dots, plain

  public var title: String { Contract.shared.backgrounds[rawValue] ?? rawValue }
}
