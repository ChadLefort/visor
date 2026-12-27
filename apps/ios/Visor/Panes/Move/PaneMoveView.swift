import SwiftUI
import VisorKit

struct PaneMoveView: View {
  private static let cancel: CGFloat = 52
  private static let lift: CGFloat = 46

  @Environment(AppModel.self) private var app
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  let mover: PhonePaneMover

  var body: some View {
    let panes = app.panes
    let window = panes.window
    let places = (mover.next ?? panes.layout).frames(in: window).panes.filter(\.value.visible)
    let ids = panes.panes.map(\.id).filter { $0 != mover.pane } + [mover.pane]

    ZStack(alignment: .topLeading) {
      Rectangle().fill(.ultraThinMaterial).overlay(Color.black.opacity(0.35))

      ZStack(alignment: .topLeading) {
        ForEach(ids, id: \.self) { id in
          if let place = places[id] { tile(id, in: place.frame) }
        }
      }
      .animation(reduceMotion ? nil : .snappy(duration: 0.22), value: mover.next)

      if mover.isNew {
        let leaving = mover.next == nil

        Image(systemName: "xmark")
          .font(.system(size: 17, weight: .semibold))
          .foregroundStyle(leaving ? Palette.bg : Palette.text)
          .frame(width: Self.cancel, height: Self.cancel)
          .background(leaving ? Palette.accent : Palette.panelLight, in: .circle)
          .scaleEffect(leaving && !reduceMotion ? 1.15 : 1)
          .animation(.snappy(duration: 0.18), value: leaving)
          .position(x: window.area.midX, y: window.area.midY)
      }

      card
    }
    .sensoryFeedback(.selection, trigger: mover.next)
    .accessibilityHidden(true)
  }

  private func tile(_ id: PaneID, in frame: CGRect) -> some View {
    let held = id == mover.pane

    let line: CGFloat = held ? 2 : 1
    let shape = ConcentricRectangle(corners: .concentric(minimum: .fixed(PaneStage.corner)))

    return
      shape
      .fill(held ? Palette.accent.opacity(0.28) : Palette.panel.opacity(0.7))
      .overlay { shape.stroke(held ? Palette.accent : Palette.border, lineWidth: line).padding(line / 2) }
      .overlay {
        if !held {
          Text(name(id))
            .font(.headline)
            .foregroundStyle(Palette.muted)
            .lineLimit(2)
            .multilineTextAlignment(.center)
            .padding(24)
        }
      }
      .frame(width: frame.width, height: frame.height)
      .offset(x: frame.minX, y: frame.minY)
      .transition(.opacity)
  }

  private var card: some View {
    HStack(spacing: 6) {
      Image(systemName: mover.isClosing ? "xmark" : mover.isNew ? "plus" : "rectangle.split.1x2")
        .foregroundStyle(Palette.accent)
        .contentTransition(.symbolEffect(.replace))
      Text(mover.isClosing ? "Close \(name(mover.pane))" : name(mover.pane))
        .foregroundStyle(Palette.text)
        .lineLimit(1)
    }
    .font(.subheadline.weight(.semibold))
    .padding(.horizontal, 14)
    .padding(.vertical, 10)
    .background(Palette.panelLight, in: .capsule)
    .overlay { Capsule().strokeBorder(Palette.accent, lineWidth: 1.5) }
    .shadow(color: .black.opacity(0.35), radius: 12, y: 4)
    .animation(.snappy(duration: 0.18), value: mover.isClosing)
    .frame(maxWidth: 240)
    .position(x: mover.point.x, y: max(mover.point.y - Self.lift, app.panes.window.top + 20))
  }

  private func name(_ id: PaneID) -> String {
    guard let pane = app.panes.pane(id) else { return "New pane" }

    return app.title(of: pane)
  }
}
