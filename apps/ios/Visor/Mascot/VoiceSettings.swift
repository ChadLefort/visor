import Foundation

enum VoiceSettings {
  static let speakReplies = "speakReplies"
  static let speaksRepliesByDefault = true
  static var speaksReplies: Bool {
    UserDefaults.standard.object(forKey: speakReplies) as? Bool ?? speaksRepliesByDefault
  }
  static let handsFree = "mascotHandsFree"
  static let defaultHandsFree = false
}
