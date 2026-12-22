enum DiffLayout: String, CaseIterable {
  case unified, split

  var label: String { self == .unified ? "Unified" : "Side by side" }
}
