import SwiftUI
import VisorKit

enum ReadingColumn {
  nonisolated static let side: CGFloat = 28

  static func widening(focusing: Bool) -> Double { focusing ? 0 : WindowLook.shared.readingWidth }

  nonisolated static func width(
    in room: CGFloat, widening: Double, pageWidth: CGFloat = DesktopLayout.shared.pageWidth
  ) -> CGFloat {
    let compact = min(pageWidth, room)

    return compact + (room - compact) * widening
  }

  nonisolated static func ownerWidth(in row: CGFloat, widening: Double) -> CGFloat? {
    widening > 0 ? nil : CGFloat(OwnerMessageWidth.shared.width(in: row))
  }
}

extension View {
  func readingColumn() -> some View { modifier(ReadingColumnModifier(side: ReadingColumn.side)) }

  func readingWidth() -> some View { modifier(ReadingColumnModifier(side: 0)) }
}

private struct ReadingColumnModifier: ViewModifier {
  let side: CGFloat
  @Environment(Keyboard.self) private var keyboard
  @Environment(\.desktopLayout) private var desktopLayout

  func body(content: Content) -> some View {
    ReadingColumnLayout(
      side: side, widening: ReadingColumn.widening(focusing: keyboard.focusing), pageWidth: desktopLayout.pageWidth
    ) {
      content
    }
  }
}

private struct ReadingColumnLayout: PlainLayout {
  let side: CGFloat
  let widening: Double
  let pageWidth: CGFloat

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    guard let view = subviews.first else { return .zero }

    let width = proposal.width ?? pageWidth + side * 2
    let size = view.sizeThatFits(ProposedViewSize(width: column(in: width), height: proposal.height))

    return CGSize(width: width, height: size.height)
  }

  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
    subviews.first?.place(
      at: CGPoint(x: bounds.midX, y: bounds.minY), anchor: .top,
      proposal: ProposedViewSize(width: column(in: bounds.width), height: proposal.height))
  }

  private func column(in width: CGFloat) -> CGFloat {
    ReadingColumn.width(in: max(width - side * 2, 0), widening: widening, pageWidth: pageWidth)
  }
}
