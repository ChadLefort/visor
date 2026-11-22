import AVFAudio
import Foundation

/// The one owner of the app's shared audio session: Sentinel's voice chat, a voice note playing, or a
/// video. Each use sets it up as it needs, and only the use that set it last lets it go.
nonisolated enum AudioSession {
  enum Use {
    case voiceChat
    case voiceNote
    case video
  }

  private static let lock = NSLock()
  nonisolated(unsafe) private static var current: Use?

  static func start(_ use: Use) throws {
    let session = AVAudioSession.sharedInstance()

    switch use {
    case .voiceChat:
      try session.setCategory(.playAndRecord, mode: .voiceChat, options: [.defaultToSpeaker, .allowBluetoothHFP])
      try session.setActive(true, options: .notifyOthersOnDeactivation)
    case .voiceNote:
      try session.setCategory(.playback, mode: .spokenAudio)
      try session.setActive(true)
    // The player turns the session on itself as it plays.
    case .video:
      try session.setCategory(.playback)
    }

    lock.withLock { current = use }
  }

  /// Lets the session go, unless another use has taken it since.
  static func end(_ use: Use) {
    let mine = lock.withLock {
      guard current == use else { return false }

      current = nil

      return true
    }

    if mine { try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation) }
  }
}
