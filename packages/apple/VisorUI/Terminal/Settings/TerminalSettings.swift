enum TerminalSettings {
  static let fontSize = "terminalFontSize"
  static let fontSizes: ClosedRange<Double> = 9...24
  #if os(macOS)
    static let defaultFontSize = 16.0
  #else
    static let defaultFontSize = 12.0
  #endif
  static let pad = "terminalPad"
  static let padX = "terminalPadX"
  static let padY = "terminalPadY"
  static let padLocked = "terminalPadLocked"
  static let keyBar = "terminalKeyBar"
  static let panelTab = "terminalSnippetGroup"
  static let collapsedRexSessions = "terminalCollapsedRexSessions"
  static let foldedRexHosts = "terminalFoldedRexHosts"
  static let rexHostFilters = "terminalRexHostFilters"
  static let rexHostOrder = "terminalRexHostOrder"
  static let snippets = "terminalSnippets"
  static let openAgentsInChat = "terminalOpenAgentsInChat"
  static let defaultOpenAgentsInChat = false
}
