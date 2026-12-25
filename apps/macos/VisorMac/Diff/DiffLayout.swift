enum DiffLayout: String, CaseIterable {
  case unified, split

  static let pullKey = "pullDiffLayout"

  var label: String { self == .unified ? "Unified" : "Side by side" }
}
