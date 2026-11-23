import Foundation

/// The keys this iPhone keeps its own choices under in UserDefaults, each named once for every
/// screen that reads or writes it.
enum AppPreferences {
  /// A theme id this iPhone picked, or empty to follow Visor.
  static let themeOverride = "themeOverride"
  /// Whether the icon on the Home Screen changes with the theme.
  static let iconFollowsTheme = "iconFollowsTheme"
  /// The Jira board this phone follows, which `JiraBoardModel` keeps.
  static let jiraBoard = "jiraBoard"
  static let jiraBacklog = "jiraBacklog"
  /// The places beside Home in the tab bar, in order.
  static let tabPlaces = "tabPlaces"
  static let slideOutOrder = "slideOutOrder"
  /// This phone's APNs device token, kept across launches.
  static let pushDevice = "apnsDevice"
  /// Where builds before the app group kept the server, read once to move it.
  static let server = "server"
  /// Whether Sentinel and Ask Visor say their replies out loud, or only show them.
  static let speakReplies = "speakReplies"
  static let speaksRepliesByDefault = true
  static var speaksReplies: Bool {
    UserDefaults.standard.object(forKey: speakReplies) as? Bool ?? speaksRepliesByDefault
  }
  static let handsFree = "sentinelHandsFree"
  /// The sites this iPhone opened lately, which `SitesStore` keeps.
  static let siteRecents = "siteRecents"
  /// The folders left open in each Code folder's file tree.
  static let openFolders = "codeOpenFolders"
}
