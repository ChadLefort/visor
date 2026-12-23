import Foundation
import Observation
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

  func control(tint: Color?, interactive: Bool = true) -> Glass {
    switch self {
    case .clear where interactive: Glass.clear.tint(tint ?? Palette.panel.opacity(0.2)).interactive()
    // oxlint-disable-next-line visor/comments -- .clear barely blurs the text under it
    case .clear: Glass.regular.tint(tint).interactive(false)
    case .regular: (tint.map { Glass.regular.tint($0) } ?? Palette.glass).interactive(interactive)
    case .solid: .identity
    }
  }

  static func edge(_ scheme: ColorScheme) -> Color { Palette.text.opacity(scheme == .light ? 0.14 : 0.08) }

  static func solid(depth: Int) -> Color {
    switch depth {
    case 0: Palette.panel
    case 1: Palette.panelLight
    default: Palette.panelLight.mix(with: Palette.text, by: 0.06)
    }
  }
}

@Observable
final class GlassLook {
  static let shared = GlassLook()

  private static let key = "windowGlass"

  var level: GlassLevel { didSet { UserDefaults.standard.set(level.rawValue, forKey: Self.key) } }

  private init() { level = UserDefaults.standard.string(forKey: Self.key).flatMap(GlassLevel.init) ?? .regular }
}

extension EnvironmentValues {
  @Entry var glassDepth = 0
}
