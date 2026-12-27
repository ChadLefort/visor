import SwiftUI
import VisorKit

struct PanesButton: View {
  private static let acrossKey = "panes.button.across"
  private static let heightKey = "panes.button.height"
  private static let least: CGFloat = 6

  @Environment(AppModel.self) private var app
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @AppStorage(Self.acrossKey) private var across = 1.0
  @AppStorage(Self.heightKey) private var height = 0.3
  // oxlint-disable-next-line visor/comments -- iOS skips a gesture's onEnded when it cancels the touch, and resets this
  @GestureState private var held: CGPoint?

  var body: some View {
    let panes = app.panes
    let spot = PanesButtonSpot(window: panes.window, keyboard: panes.keyboard)
    let rest = spot.rest(across: across, height: height)
    let middle = held ?? rest
    let leaving = held.map(spot.isOff) ?? false
    let away = spot.isLeading(middle) ? -PanesButtonSpot.side : PanesButtonSpot.side

    ZStack {
      if panes.layout.filled != nil {
        Image(systemName: leaving ? "xmark" : "rectangle.split.1x2")
          .font(.system(size: 18, weight: .semibold))
          .foregroundStyle(Palette.accent)
          .contentTransition(.symbolEffect(.replace))
          .frame(width: PanesButtonSpot.side, height: PanesButtonSpot.side)
          .controlGlass(in: .circle)
          .contentShape(.circle)
          // oxlint-disable-next-line visor/comments -- iOS counts a short swipe as a tap when the tap may go first
          .gesture(carry(from: rest, in: spot).exclusively(before: TapGesture().onEnded { panes.showAll() }))
          .accessibilityElement()
          .accessibilityLabel("Show all panes")
          .accessibilityAddTraits(.isButton)
          .accessibilityIdentifier("show-all-panes")
          .accessibilityAction { panes.showAll() }
          .accessibilityAction(named: closing) { panes.closeCovered() }
          .position(middle)
          .transition(.offset(x: reduceMotion ? 0 : away).combined(with: .opacity))
      }
    }
    .animation(held == nil && !reduceMotion ? .snappy : nil, value: middle)
    .animation(.snappy, value: leaving)
    .sensoryFeedback(.impact(weight: .medium), trigger: leaving) { _, leaving in leaving }
  }

  private var closing: String {
    let covered = app.panes.covered

    return covered.count == 1 ? "Close \(app.panes.name(covered[0]))" : "Close the other panes"
  }

  private func carry(from rest: CGPoint, in spot: PanesButtonSpot) -> some Gesture {
    DragGesture(minimumDistance: Self.least, coordinateSpace: .global)
      .updating($held) { drag, held, _ in held = rest.moved(by: drag.translation) }
      .onEnded { drag in
        let middle = rest.moved(by: drag.translation)
        let heading = rest.moved(by: drag.predictedEndTranslation)

        if spot.leaves(from: rest, at: middle, heading: heading) {
          app.panes.closeCovered()
        } else {
          across = spot.across(middle)
          height = spot.height(middle)
        }
      }
  }
}

extension CGPoint {
  fileprivate func moved(by travel: CGSize) -> CGPoint { CGPoint(x: x + travel.width, y: y + travel.height) }
}
