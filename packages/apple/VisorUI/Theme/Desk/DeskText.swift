#if os(macOS)
  import SwiftUI

  // oxlint-disable-next-line visor/comments -- macOS text styles run 10 to 13 points and ignore a text size setting; symbols are sized to the frame or words beside them
  enum DeskText: CGFloat {
    case tag = 11
    case note = 13
    case body = 14
    case heading = 16
    case page = 22
  }

  extension Font {
    static func desk(_ step: DeskText, weight: Font.Weight? = nil) -> Font {
      .system(size: step.rawValue, weight: weight)
    }

    static func mono(_ step: DeskText, weight: Font.Weight = .regular) -> Font { .mono(step.rawValue, weight: weight) }
  }
#endif
