#if os(macOS)
  import SwiftUI

  // oxlint-disable-next-line visor/comments -- macOS text styles run 10 to 13 points and don't follow a text size setting
  /// The sizes the Mac app's words come in. Symbols are sized to the frame or the words beside them.
  enum DeskText: CGFloat {
    case tag = 11
    case caption = 12
    case body = 13
    case row = 14
    case reading = 15
    case title = 16
    case cardTitle = 17
    case page = 22
    case hero = 28
  }

  extension Font {
    static func desk(_ step: DeskText, weight: Font.Weight? = nil) -> Font {
      .system(size: step.rawValue, weight: weight)
    }

    static func mono(_ step: DeskText, weight: Font.Weight = .regular) -> Font { .mono(step.rawValue, weight: weight) }
  }
#endif
