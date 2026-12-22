#if os(macOS)
  import Foundation
  import Observation
  import VisorKit

  @Observable
  final class WindowLook {
    static let shared = WindowLook()

    private static let opacityKey = "windowOpacity"
    private static let readingWidthKey = "readingWidth"
    private static let defaultOpacity = 0.75

    var opacity: Double { didSet { UserDefaults.standard.set(opacity, forKey: Self.opacityKey) } }
    var readingWidth: Double { didSet { UserDefaults.standard.set(readingWidth, forKey: Self.readingWidthKey) } }

    private init() {
      let defaults = UserDefaults.standard
      let range = WindowOpacity.range
      let saved = defaults.object(forKey: Self.opacityKey) == nil ? nil : defaults.double(forKey: Self.opacityKey)

      opacity = min(max(saved ?? Self.defaultOpacity, range.lowerBound), range.upperBound)
      readingWidth = min(max(defaults.double(forKey: Self.readingWidthKey), 0), 1)
    }
  }
#endif
