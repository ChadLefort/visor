import SwiftUI

enum TranscriptRoom {
  #if os(macOS)
    static let top = Space.lg
    static let side = ReadingColumn.side
    static let bottom = Space.xl
    static let gap = Space.xl
  #else
    static let top: CGFloat = 12
    static let side: CGFloat = 16
    static let bottom: CGFloat = 31
    static let gap: CGFloat = 18
  #endif

  static func ownerWidth(in row: CGFloat) -> CGFloat? {
    #if os(macOS)
      ReadingColumn.ownerWidth(in: row, widening: WindowLook.shared.readingWidth)
    #else
      nil
    #endif
  }
}

extension View {
  /// The room the transcript keeps around its rows, for what stands in for them.
  func transcriptRoom() -> some View {
    #if os(macOS)
      readingColumn().padding(.bottom, TranscriptRoom.bottom)
    #else
      padding(.horizontal, TranscriptRoom.side).padding(.bottom, TranscriptRoom.bottom)
    #endif
  }
}
