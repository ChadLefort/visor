import SwiftUI

enum Motion {
  static let unfoldDuration = 0.35
  static let unfold = Animation.spring(duration: unfoldDuration, bounce: 0)
  static let crossfadeDuration = 0.2
  static let crossfade = Animation.easeInOut(duration: crossfadeDuration)
  static let handoverDuration = 0.3
  static let handover = Animation.easeInOut(duration: handoverDuration)
  static let stagger = 0.05

  static let handOff = AnyTransition.asymmetric(
    insertion: .opacity.animation(.easeOut(duration: 0.15).delay(0.1)),
    removal: .opacity.animation(.easeIn(duration: 0.1)))

  static func unfold(still: Bool) -> Animation { still ? crossfade : unfold }

  static func delay(_ index: Int, of count: Int) -> Double {
    count > 1 ? min(0.04, stagger / Double(count - 1)) * Double(index) : 0
  }
}
