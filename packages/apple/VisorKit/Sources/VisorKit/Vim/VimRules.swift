import Foundation

public struct PromptKeyNames: Decodable, Sendable {
  public let escape: String
  public let enter: String
  public let backspace: String
  public let down: String
  public let up: String
  public let left: String
  public let right: String
  public let leave: String
  public let redo: String
}

public struct VimLanding: Decodable, Sendable {
  public let opacity: Double
  let durationMs: Int

  public var duration: Double { Double(durationMs) / 1000 }

  public static var shared: VimLanding { VimRules.shared.landing }
}

public struct VimFocusRing: Decodable, Sendable {
  public let width: Double
  public let offset: Double
  public let defaultRadius: Double

  public static var shared: VimFocusRing { VimRules.shared.focusRing }
}

struct VimRules: Decodable, Sendable {
  struct Chord: Decodable, Sendable {
    let mod: Bool
    let ctrl: Bool
    let alt: Bool
    let shift: Bool
    let key: String

    var held: Bool { mod || ctrl || alt }

    // oxlint-disable-next-line visor/comments -- the keymap's Mod is Command on a Mac
    // Mod is Command here, as the web reads it on a Mac.
    func matches(_ press: VimPress) -> Bool {
      guard mod == press.command, ctrl == press.control, alt == press.option else { return false }

      if key.utf16.count == 1 && !held { return key == press.key }

      if shift != press.shift { return false }

      return key.utf16.count == 1 ? key == press.key.lowercased() : key == press.key
    }
  }

  struct MotionKeys: Decodable, Sendable {
    let action: String
    let motion: String
    let keys: [[Chord]]
  }

  let modes: [String]
  let modeLabels: [String: String]
  let keys: PromptKeyNames
  let sequenceMs: Int
  let landing: VimLanding
  let focusRing: VimFocusRing
  let motions: [MotionKeys]

  static var shared: VimRules { Contract.shared.vim }
}
