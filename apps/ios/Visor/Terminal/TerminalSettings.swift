/// The terminal's settings on this iPhone, by the keys they're saved under, and their defaults.
enum TerminalSettings {
  static let fontSize = "terminalFontSize"
  static let fontSizes: ClosedRange<Double> = 9...24
  static let defaultFontSize = 13.0
  /// Whether the arrow pad is out, and where it was dragged and locked.
  static let pad = "terminalPad"
  static let padX = "terminalPadX"
  static let padY = "terminalPadY"
  static let padLocked = "terminalPadLocked"
  /// Whether the pane switcher is out, and where it was dragged and locked.
  static let panes = "terminalPanes"
  static let panesX = "terminalPanesX"
  static let panesY = "terminalPanesY"
  static let panesLocked = "terminalPanesLocked"
  /// The key bar's items in the owner's order, as `KeyBarItem` ids.
  static let keyBar = "terminalKeyBar"
  /// The snippets panel's tab on show.
  static let panelTab = "terminalSnippetGroup"
  static let snippets = "terminalSnippets"
}
