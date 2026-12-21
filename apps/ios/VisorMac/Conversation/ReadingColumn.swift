import SwiftUI
import VisorKit

enum ReadingColumn {
  static let side: CGFloat = 28

  static var widening: Double { Keyboard.shared.focusing ? 0 : WindowLook.shared.readingWidth }

  static func width(in room: CGFloat) -> CGFloat { width(in: room, widening: widening) }

  nonisolated static func width(in room: CGFloat, widening: Double) -> CGFloat {
    let compact = min(DesktopLayout.shared.pageWidth, room)

    return compact + (room - compact) * widening
  }
}

extension View {
  func readingColumn() -> some View {
    ReadingColumnLayout(side: ReadingColumn.side, widening: ReadingColumn.widening) { self }
  }

  func readingWidth() -> some View {
    ReadingColumnLayout(side: 0, widening: ReadingColumn.widening) { self }
  }
}

private struct ReadingColumnLayout: Layout {
  let side: CGFloat
  let widening: Double

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    guard let view = subviews.first else { return .zero }

    let width = proposal.width ?? DesktopLayout.shared.pageWidth + side * 2
    let size = view.sizeThatFits(ProposedViewSize(width: column(in: width), height: proposal.height))

    return CGSize(width: width, height: size.height)
  }

  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
    subviews.first?.place(
      at: CGPoint(x: bounds.midX, y: bounds.minY), anchor: .top,
      proposal: ProposedViewSize(width: column(in: bounds.width), height: bounds.height))
  }

  private func column(in width: CGFloat) -> CGFloat {
    ReadingColumn.width(in: max(width - side * 2, 0), widening: widening)
  }
}
