import SwiftUI

enum GlassLevel: String, CaseIterable, Identifiable {
  case clear, regular, solid

  var id: Self { self }
  var title: String { rawValue.capitalized }

  func drawn(plain: Bool) -> GlassLevel { plain ? .solid : self }

  // oxlint-disable-next-line visor/comments -- Apple asks for a dimming layer under glass that shows bright content
  /// How much black a dark theme lays under a panel's glass, so dim text reads over a white desktop.
  static let shade = 0.4

  var wash: Double {
    switch self {
    case .clear: 0.3
    case .regular: 0.75
    case .solid: 1
    }
  }

  var panel: Glass { self == .solid ? .identity : .regular }

  func control(tint: Color?) -> Glass {
    switch self {
    case .clear: Glass.clear.tint(tint ?? Palette.panel.opacity(0.2)).interactive()
    case .regular: (tint.map { Glass.regular.tint($0) } ?? Palette.glass).interactive()
    case .solid: .identity
    }
  }
}
