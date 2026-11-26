import Foundation

enum AppPreferences {
  static let themeOverride = "themeOverride"
  static let iconFollowsTheme = "iconFollowsTheme"
  static let jiraBoard = "jiraBoard"
  static let jiraBacklog = "jiraBacklog"
  static let tabPlaces = "tabPlaces"
  static let slideOutOrder = "slideOutOrder"
  static let pushDevice = "apnsDevice"
  /// Where builds before the app group kept the server, read once to move it.
  static let server = "server"
  static let speakReplies = "speakReplies"
  static let speaksRepliesByDefault = true
  static var speaksReplies: Bool {
    UserDefaults.standard.object(forKey: speakReplies) as? Bool ?? speaksRepliesByDefault
  }
  static let handsFree = "sentinelHandsFree"
  static let dictationEngine = "dictationEngine"
  static let whisperModel = "whisperModel"
  static let siteRecents = "siteRecents"
  static let openFolders = "codeOpenFolders"
  /// The linked Visor on screen when the app last closed, by its address, which the app comes back to.
  static let shownInstance = "shownInstance"
  /// The last answer Visor gave about error reports, kept so a crash while the app launches can still be reported.
  static let errorReportsTarget = "errorReportsTarget"
}
