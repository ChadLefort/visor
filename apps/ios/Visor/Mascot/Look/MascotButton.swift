import SwiftUI
import VisorKit

/// A system tab can't report a long press, so this sits over the `.prominent` tab, which stays in the
/// bar to hold its place: without it the bar stretches across the slot.
struct MascotButton: View {
  @Environment(AppModel.self) private var app
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(\.accessibilityReduceTransparency) private var plain
  @State private var touching = false
  @State private var opened = 0

  /// The prominent tab's frame on an iPhone 17: 62 points round, 21 in from the screen's right and
  /// bottom edges, as the tab bar floats.
  static let side: CGFloat = 62
  static let inset: CGFloat = 21

  var body: some View {
    face
      .scaleEffect(touching && !reduceMotion ? 1.08 : 1)
      .animation(.snappy, value: touching)
      .contentShape(.circle)
      .holdToTalk(touching: $touching, tapped: type)
      .sensoryFeedback(.impact(weight: .medium), trigger: app.mascot?.listening == .whileHeld) { _, held in held }
      .sensoryFeedback(.impact(weight: .light), trigger: opened)
      .accessibilityElement()
      .accessibilityLabel("Ask Visor")
      .accessibilityAddTraits(.isButton)
      .accessibilityIdentifier("mascot-button")
      .accessibilityAction { type() }
      .accessibilityAction(named: "Type") { type() }
      // VoiceOver can't hold, so Talk listens until a pause, as the Action button's ask does.
      .accessibilityAction(named: "Talk") { app.summonMascot() }
      .background(SlotHider(tabs: app.tabs))
  }

  @ViewBuilder private var face: some View {
    let mark = MascotMark(halo: 0)
      .frame(width: 36, height: 36)
      .frame(width: Self.side, height: Self.side)

    if GlassLook.shared.level.drawn(plain: plain) == .solid {
      mark
    } else {
      mark.controlGlass(in: .circle, interactive: false)
    }
  }

  private func type() {
    guard app.compose == nil else { return }

    app.compose = NewChatRequest()
    opened += 1
  }
}

/// Takes the `.prominent` tab under the button out of VoiceOver, which a tab's own modifiers can't,
/// so the button is the one element there.
private struct SlotHider: UIViewRepresentable {
  let tabs: [Place]

  func makeUIView(context: Context) -> Watcher { Watcher() }

  func updateUIView(_ view: Watcher, context: Context) {
    DispatchQueue.main.async { view.hide() }
  }

  final class Watcher: UIView {
    override func didMoveToWindow() {
      super.didMoveToWindow()
      DispatchQueue.main.async { [weak self] in self?.hide() }
    }

    override func layoutSubviews() {
      super.layoutSubviews()
      hide()
    }

    func hide() {
      guard let window, let bar = Self.tabBar(in: window) else { return }

      for view in Self.all(in: bar) where view.accessibilityLabel == "Visor" {
        view.isAccessibilityElement = false
        view.accessibilityElementsHidden = true
      }
    }

    private static func tabBar(in view: UIView) -> UITabBar? {
      if let bar = view as? UITabBar { return bar }

      return view.subviews.lazy.compactMap { tabBar(in: $0) }.first
    }

    private static func all(in view: UIView) -> [UIView] {
      [view] + view.subviews.flatMap { all(in: $0) }
    }
  }
}
