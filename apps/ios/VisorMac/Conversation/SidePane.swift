import SwiftUI
import VisorKit

@Observable
final class SidePaneWidth {
  static let least = SidePaneWidths.shared.min
  let opening: Double?
  private(set) var chosen: Double?
  @ObservationIgnored private let key: String

  init(key: String, opening: Double?) {
    self.key = key
    self.opening = opening
    chosen = UserDefaults.standard.object(forKey: key) as? Double
  }

  func shown(in space: Double) -> Double {
    let room = max(space / 2, space - DesktopLayout.shared.conversationRoom)

    return max(Self.least, min(chosen ?? opening ?? space / 2, room))
  }

  func choose(_ width: Double?) {
    chosen = width.map { max(Self.least, $0.rounded()) }

    if let chosen {
      UserDefaults.standard.set(chosen, forKey: key)
    } else {
      UserDefaults.standard.removeObject(forKey: key)
    }
  }
}

extension View {
  func sidePane<Pane: View>(
    _ width: SidePaneWidth, shown: Bool, expanded: Bool = false, label: String, @ViewBuilder pane: @escaping () -> Pane
  ) -> some View {
    modifier(SidePaneColumn(width: width, shown: shown, expanded: shown && expanded, label: label, pane: pane))
  }
}

private struct SidePaneColumn<Pane: View>: ViewModifier {
  let width: SidePaneWidth
  let shown: Bool
  let expanded: Bool
  let label: String
  let pane: () -> Pane
  @State private var dragStart: Double?

  func body(content: Content) -> some View {
    GeometryReader { space in
      HStack(spacing: 0) {
        content
          .frame(maxWidth: expanded ? 0 : .infinity)
          .opacity(expanded ? 0 : 1)
          .allowsHitTesting(!expanded)
          .accessibilityHidden(expanded)

        if shown {
          let fitted = width.shown(in: space.size.width)

          if !expanded {
            Divider()
              .overlay(Palette.borderSubtle)
              .overlay { handle(fitted) }
          }

          pane()
            .frame(width: expanded ? nil : fitted)
            .frame(maxWidth: expanded ? .infinity : nil)
            .transition(.move(edge: .trailing).combined(with: .opacity))
        }
      }
    }
    .animation(DeskMotion.panel(), value: shown)
    .animation(DeskMotion.panel(), value: expanded)
  }

  private func handle(_ fitted: Double) -> some View {
    Color.clear
      .frame(width: 8)
      .contentShape(.rect)
      .pointerStyle(.columnResize)
      .gesture(
        DragGesture(minimumDistance: 1, coordinateSpace: .global)
          .onChanged {
            let start = dragStart ?? fitted

            dragStart = start
            width.choose(start - $0.translation.width)
          }
          .onEnded { _ in dragStart = nil }
      )
      .onTapGesture(count: 2) { width.choose(nil) }
      .accessibilityElement()
      .accessibilityLabel(label)
      .accessibilityValue("\(Int(fitted)) points")
      .accessibilityAdjustableAction { direction in
        width.choose(fitted + (direction == .increment ? 20 : -20))
      }
  }
}
