import AVFAudio
import Foundation

nonisolated enum AudioSession {
  enum Use {
    case voiceChat
    case dictation
    case voiceNote
    case video
  }

  #if os(iOS)
    private static let lock = NSLock()
    nonisolated(unsafe) private static var current: Use?

    static func start(_ use: Use) throws {
      let session = AVAudioSession.sharedInstance()

      switch use {
      case .voiceChat:
        try session.setCategory(.playAndRecord, mode: .voiceChat, options: [.defaultToSpeaker, .allowBluetoothHFP])
        try session.setActive(true, options: .notifyOthersOnDeactivation)
      case .dictation:
        try session.setCategory(.record, mode: .default, options: [.allowBluetoothHFP])
        try session.setActive(true, options: .notifyOthersOnDeactivation)
      case .voiceNote:
        try session.setCategory(.playback, mode: .spokenAudio)
        try session.setActive(true)
      case .video:
        try session.setCategory(.playback)
      }

      lock.withLock { current = use }
    }

    static func end(_ use: Use) {
      let mine = lock.withLock {
        guard current == use else { return false }

        current = nil

        return true
      }

      if mine { try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation) }
    }
  #else
    // oxlint-disable-next-line visor/comments -- AVAudioSession is iOS-only
    // Mac apps share the sound hardware without a session to claim.
    static func start(_ use: Use) throws {}
    static func end(_ use: Use) {}
  #endif
}
