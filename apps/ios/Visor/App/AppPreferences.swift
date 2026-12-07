import Foundation

enum AppPreferences {
  static let themeOverride = "themeOverride"
  static let iconFollowsTheme = "iconFollowsTheme"
  static let jiraBoard = "jiraBoard"
  static let jiraBacklog = "jiraBacklog"
  static let calendarScope = "calendarScope"
  static let calendarHidden = "calendarHidden"
  static let tabPlaces = "tabPlaces"
  static let slideOutOrder = "slideOutOrder"
  static let pushDevice = "apnsDevice"
  static let speakReplies = "speakReplies"
  static let chatVoices = "chatVoices"
  static let speaksRepliesByDefault = true
  static var speaksReplies: Bool {
    UserDefaults.standard.object(forKey: speakReplies) as? Bool ?? speaksRepliesByDefault
  }
  static let handsFree = "mascotHandsFree"
  static let dictationEngine = "dictationEngine"
  static let whisperModel = "whisperModel"
  static let siteRecents = "siteRecents"
  static let siteScreen = "siteScreen"
  static let siteLayout = "siteLayout"
  static let openDirectories = "codeOpenFolders"
  static let shownInstance = "shownInstance"
}
