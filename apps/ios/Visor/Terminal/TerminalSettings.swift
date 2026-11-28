/// The terminal's settings on this iPhone, by the keys they're saved under, and their defaults.
enum TerminalSettings {
  static let fontSize = "terminalFontSize"
  static let fontSizes: ClosedRange<Double> = 9...24
  static let defaultFontSize = 12.0
  static let pad = "terminalPad"
  static let padX = "terminalPadX"
  static let padY = "terminalPadY"
  static let padLocked = "terminalPadLocked"
  static let keyBar = "terminalKeyBar"
  static let panelTab = "terminalSnippetGroup"
  static let snippets = "terminalSnippets"
  static let openAgentsInChat = "terminalOpenAgentsInChat"
  static let defaultOpenAgentsInChat = false
}
