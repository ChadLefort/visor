import SwiftUI
import VisorKit

struct SidebarPeekLayer: View {
  @Environment(AppModel.self) private var app
  @Environment(DrawerWidths.self) private var drawers
  @Environment(Keyboard.self) private var keyboard
  @Environment(\.accessibilityReduceMotion) private var still

  var body: some View {
    let peek = SidebarPeek.shared

    ZStack {
      if !keyboard.treeHidden, let subject = peek.shown {
        PeekPlacement(left: drawers.navigationShown + Space.xs, top: peek.top) {
          PeekCard(subject: subject).id(subject.id)
        }
        .transition(still ? .opacity : .opacity.combined(with: .offset(x: -Space.xs)))
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .ignoresSafeArea(.container, edges: .top)
    .animation(DeskMotion.hover, value: peek.shown == nil || keyboard.treeHidden)
    .onChange(of: keyboard.treeHidden) { peek.close() }
    .onChange(of: app.paletteOpen) { peek.close() }
  }
}

private struct PeekPlacement: Layout {
  let left: CGFloat
  let top: CGFloat

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    proposal.replacingUnspecifiedDimensions()
  }

  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
    let most = ProposedViewSize(width: PeekCard.width, height: bounds.height - 2 * Space.sm)

    for card in subviews {
      let height = card.sizeThatFits(most).height
      let lowest = max(bounds.height - height - Space.sm, Space.sm)
      let y = min(max(top - Space.xs, Space.sm), lowest)

      card.place(at: CGPoint(x: bounds.minX + left, y: bounds.minY + y), proposal: most)
    }
  }
}
