/// The terminal's settings on this iPhone, by the keys they're saved under.
enum TerminalSettings {
  static let fontSize = "terminalFontSize"
  static let fontSizes: ClosedRange<Double> = 9...24
  static let defaultFontSize = 13.0
  /// Whether the arrow pad is out, and where it was dragged and locked.
  static let pad = "terminalPad"
  static let padX = "terminalPadX"
  static let padY = "terminalPadY"
  static let padLocked = "terminalPadLocked"
  /// The snippets panel's group on show.
  static let snippetGroup = "terminalSnippetGroup"
}
