import SwiftUI
import VisorKit

struct PaneColumn: View {
  // oxlint-disable-next-line visor/comments -- iOS has no way to ask where it draws these, so they were measured on the Duo
  /// Where iOS draws one pane's tabs, its mascot tab and its first bar button, so none of them move when panes open.
  private static let margin = MascotButton.columnInset
  private static let button = MascotButton.columnSide
  private static let firstButton: CGFloat = 174
  private static let gap: CGFloat = 12

  @Environment(AppModel.self) private var app
  let frame: CGRect

  var body: some View {
    let waiting = app.panes.waitingCount

    VStack(spacing: Self.gap) {
      if waiting > 0 {
        WaitingPanes(count: waiting)
          .frame(width: Self.button, height: Self.button)
          .padding(.top, Self.firstButton)
          .transition(.opacity)
      }

      Spacer(minLength: 0)
      ColumnTabs().frame(width: Self.button)
      MascotButton(side: Self.button)
    }
    .padding(.bottom, Self.margin)
    .padding(frame.minX > 0 ? .trailing : .leading, Self.margin)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: frame.minX > 0 ? .trailing : .leading)
    .background(Palette.bg, in: .rect(cornerRadius: PaneStage.corner))
    .animation(.snappy, value: waiting)
  }
}

private struct ColumnTabs: View {
  private static let pitch: CGFloat = 50
  private static let chosen = CGSize(width: 44, height: 58)

  @Environment(AppModel.self) private var app
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var picks = 0

  var body: some View {
    let tabs = app.tabs
    let shown = app.panes.focused.asking == .empty ? nil : app.shownTab

    VStack(spacing: 0) {
      ForEach(tabs) { place in
        Button {
          pick(place)
        } label: {
          icon(place)
            .font(.system(size: 23, weight: .medium))
            .foregroundStyle(place == shown ? Palette.accent : .primary)
            .frame(maxWidth: .infinity)
            .frame(height: Self.pitch)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(place.title)
        .accessibilityAddTraits(place == shown ? .isSelected : [])
        .accessibilityIdentifier("column-\(place.rawValue)")
      }
    }
    .padding(.vertical, 6)
    .background(alignment: .top) {
      if let index = shown.flatMap(tabs.firstIndex(of:)) {
        Capsule()
          .fill(Palette.bg.mix(with: .black, by: 0.1, in: .device))
          .frame(width: Self.chosen.width, height: Self.chosen.height)
          .offset(y: 2 + Self.pitch * CGFloat(index))
      }
    }
    .controlGlass(in: .capsule)
    .animation(reduceMotion ? nil : .snappy, value: shown)
    .sensoryFeedback(.selection, trigger: picks)
    .accessibilityElement(children: .contain)
    .accessibilityAddTraits(.isTabBar)
  }

  @ViewBuilder private func icon(_ place: Place) -> some View {
    if let mark = place.mark { mark.tabIcon } else { Image(systemName: place.symbol) }
  }

  private func pick(_ place: Place) {
    if place == app.shownTab {
      app.show(place.path)
    } else {
      app.navigation.tab = place
      picks += 1
    }
  }
}

private struct WaitingPanes: View {
  @Environment(AppModel.self) private var app
  let count: Int

  var body: some View {
    Button {
      app.panes.bringUpWaiting()
    } label: {
      Image(systemName: "square.on.square")
        .font(.system(size: 19, weight: .medium))
        .foregroundStyle(Palette.accent)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .contentShape(.circle)
    }
    .buttonStyle(.plain)
    .controlGlass(in: .circle)
    .overlay(alignment: .topTrailing) {
      Text("\(count)")
        .font(.caption2.weight(.bold).monospacedDigit())
        .foregroundStyle(Palette.onAccent)
        .padding(.horizontal, 5)
        .frame(minWidth: 20, minHeight: 20)
        .background(Palette.accent, in: .capsule)
        .offset(x: 3, y: -4)
        .allowsHitTesting(false)
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(count == 1 ? "Show the other pane" : "Show the other \(count) panes")
    .accessibilityAddTraits(.isButton)
    .accessibilityAction { app.panes.bringUpWaiting() }
    .accessibilityIdentifier("waiting-panes")
  }
}
