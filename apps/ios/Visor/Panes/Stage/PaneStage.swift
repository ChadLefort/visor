import SwiftUI
import VisorKit

struct PaneStage: View {
  static let corner: CGFloat = 26
  private static let handle = CGSize(width: 120, height: 36)

  @Environment(AppModel.self) private var app
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  var body: some View {
    let panes = app.panes
    let frames = panes.frames
    let several = panes.several
    let shown = panes.shown
    let motion: Animation? = panes.dragging ? nil : reduceMotion ? .easeOut(duration: 0.15) : .snappy

    ZStack(alignment: .topLeading) {
      (several ? Self.gapColor : Palette.bg)

      ForEach(panes.panes) { pane in
        if let place = frames.panes[pane.id] {
          PanePage(
            pane: pane, position: several ? panes.position(pane.id) : nil, focused: pane.id == panes.focused.id,
            shown: shown.contains(pane.id),
            margins: EdgeInsets(panes.window, over: place), clear: EdgeInsets(place.clear)
          )
          .frame(width: place.frame.width, height: place.frame.height)
          .clipShape(.rect(cornerRadius: several ? Self.corner : 0))
          .offset(x: place.frame.minX, y: place.frame.minY)
          .opacity(place.visible ? 1 : 0)
          .allowsHitTesting(place.visible)
          .accessibilityHidden(!place.visible || place.frame.minY < 0)
        }
      }

      ForEach(frames.gaps) { gap in
        let frame = gap.divider.frame
        let across = gap.divider.axis == .column
        let size = across ? Self.handle : CGSize(width: Self.handle.height, height: Self.handle.width)

        PaneHandle(gap: gap)
          .frame(width: size.width, height: size.height)
          .offset(x: frame.midX - size.width / 2, y: frame.midY - size.height / 2)
          .transition(.opacity)
      }

      if several, let column = panes.window.column {
        PaneColumn(frame: column)
          .frame(width: column.width, height: column.height)
          .offset(x: column.minX, y: column.minY)
          .transition(.opacity)
      }

      PanesButton()

      ZStack {
        if let mover = panes.mover { PaneMoveView(mover: mover).transition(.opacity) }
      }
      .animation(.easeOut(duration: 0.18), value: panes.mover == nil)
    }
    // oxlint-disable-next-line visor/comments -- iOS moves the page itself as a Duo turns or folds
    // On what moves the panes rather than their frames, which also change as a Duo turns or folds and iOS moves them.
    .animation(motion, value: panes.layout)
    .animation(motion, value: panes.keyboard)
    .environment(\.paneColumn, several && panes.window.column != nil)
    .background { PaneTouches() }
    .background {
      TitleBarPull(
        panes: panes,
        pulling: { app.palettePull = $0 },
        pulled: { open in
          withAnimation(.spring(response: 0.38, dampingFraction: 0.78)) {
            app.paletteOpen = open
            app.palettePull = 0
          }
        })
    }
    .followsPaneKeyboard()
    .savesPanes()
    .task(id: panes.origin) { await panes.buildWaiting() }
  }

  private static var gapColor: Color {
    Palette.bg.mix(with: .black, by: ThemeStore.shared.theme.light ? 0.12 : 0.5, in: .device)
  }
}

private struct PanePage: View {
  // oxlint-disable-next-line visor/comments -- the soft scroll edge blurs a page up to its frame and stops there in a line
  /// Ends the page softly where it starts inside its card, above the bar's buttons.
  private static let fade: CGFloat = 10

  @Environment(AppModel.self) private var app
  let pane: PhonePane
  let position: String?
  let focused: Bool
  let shown: Bool
  let margins: EdgeInsets
  let clear: EdgeInsets
  @State private var backdrop: Color?

  var body: some View {
    ZStack {
      if pane.built { PaneTabs(pane: pane).accessibilityHidden(pane.asking != nil).transition(.identity) }

      if pane.asking != nil { PanePicker(pane: pane).safeAreaPadding(margins).transition(.opacity) }
    }
    .animation(.snappy, value: pane.asking)
    .accessibilityElement(children: .contain)
    .accessibilityLabel(label)
    .overlay(alignment: .top) {
      if clear.top > 0 {
        LinearGradient(colors: [ground, ground.opacity(0)], startPoint: .top, endPoint: .bottom)
          .frame(height: Self.fade)
          .allowsHitTesting(false)
          .accessibilityHidden(true)
      }
    }
    .padding(clear)
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .background(ground)
    .environment(\.paneBackdrop, $backdrop)
    .environment(\.phonePane, pane)
    .environment(\.paneShown, shown)
    .environment(
      \.paneCue, position == nil ? nil : PaneCue(focused: focused) { [panes = app.panes] in panes.ask(pane.id) })
  }

  private var ground: Color { backdrop ?? Palette.bg }

  private var label: Text {
    guard let position else { return Text(verbatim: "") }

    return Text("\(position.capitalized(with: nil)) pane, \(app.title(of: pane))")
  }
}

extension AppModel {
  func title(of pane: PhonePane) -> String {
    if case .conversation(let key)? = pane.route, let chat = conversation(key) { return chat.summary }

    let noun = pane.noun

    return noun.prefix(1).uppercased() + noun.dropFirst()
  }
}

extension PhonePane {
  fileprivate var built: Bool { asking != .empty && !waiting }
}

extension EdgeInsets {
  fileprivate init(_ clear: PhonePaneFrame.Clear) {
    self.init(top: clear.top, leading: clear.leading, bottom: clear.bottom, trailing: clear.trailing)
  }

  // oxlint-disable-next-line visor/comments -- a UIKit tab view finds the window's safe area itself and a SwiftUI view here doesn't
  /// How far the window's safe area reaches into a pane.
  fileprivate init(_ window: PhoneWindow, over place: PhonePaneFrame) {
    let frame = place.frame

    self.init(
      top: max(window.top - frame.minY - place.clear.top, 0), leading: max(window.leading - frame.minX, 0),
      bottom: max(frame.maxY - window.size.height + window.bottom, 0),
      trailing: max(frame.maxX - window.size.width + window.trailing, 0))
  }
}
