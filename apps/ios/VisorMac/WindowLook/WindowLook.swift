import Foundation
import Observation
import VisorKit

enum GlassLevel: String, CaseIterable, Identifiable {
  case clear, regular, solid

  var id: Self { self }
}

@Observable
final class WindowLook {
  static let shared = WindowLook()

  private static let opacityKey = "windowOpacity"
  private static let glassKey = "windowGlass"
  private static let readingWidthKey = "readingWidth"
  private static let defaultOpacity = 0.75

  var opacity: Double { didSet { UserDefaults.standard.set(opacity, forKey: Self.opacityKey) } }
  var glass: GlassLevel { didSet { UserDefaults.standard.set(glass.rawValue, forKey: Self.glassKey) } }
  var readingWidth: Double { didSet { UserDefaults.standard.set(readingWidth, forKey: Self.readingWidthKey) } }

  private init() {
    let defaults = UserDefaults.standard
    let range = WindowOpacity.range
    let saved = defaults.object(forKey: Self.opacityKey) == nil ? nil : defaults.double(forKey: Self.opacityKey)

    opacity = min(max(saved ?? Self.defaultOpacity, range.lowerBound), range.upperBound)
    glass = defaults.string(forKey: Self.glassKey).flatMap(GlassLevel.init) ?? .regular
    readingWidth = min(max(defaults.double(forKey: Self.readingWidthKey), 0), 1)
  }
}
