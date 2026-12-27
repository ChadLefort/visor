import SwiftUI
import VisorKit

/// A system tab can't report a long press, so this sits over the `.prominent` tab, which stays in the
/// bar to hold its place: without it the bar stretches across the slot.
struct MascotButton: View {
  @Environment(AppModel.self) private var app
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var touching = false
  @State private var opened = 0

  /// The prominent tab's frame on an iPhone 17: 62 points round, 21 in from the screen's right and
  /// bottom edges, as the tab bar floats.
  static let side: CGFloat = 62
  static let inset: CGFloat = 21

  // oxlint-disable-next-line visor/comments -- iOS has no way to ask where it draws these, so they were measured on the Duo
  /// The same tab's frame where iOS puts the tabs in a column at the window's side.
  static let columnSide: CGFloat = 48
  static let columnInset: CGFloat = 24

  var side = Self.side

  var body: some View {
    MascotMark(halo: 0)
      .frame(width: side * 36 / Self.side, height: side * 36 / Self.side)
      .frame(width: side, height: side)
      .controlGlass(in: .circle, interactive: false)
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
  }

  private func type() {
    guard app.compose == nil else { return }

    app.compose = NewChatRequest()
    opened += 1
  }
}

struct TabMascotButton: View {
  @Environment(AppModel.self) private var app
  @Binding var inset: CGFloat

  var body: some View {
    let window = app.panes.window
    let column = window.column

    MascotButton(side: column == nil ? MascotButton.side : MascotButton.columnSide)
      .background(SlotHider(tabs: app.tabs, window: window) { inset = $0 })
      .padding(.horizontal, column == nil ? inset : MascotButton.columnInset)
      .padding(.bottom, column == nil ? MascotButton.inset : MascotButton.columnInset)
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: column?.minX == 0 ? .bottomLeading : .bottomTrailing)
      .ignoresSafeArea()
  }
}

/// Takes the `.prominent` tab under the button out of VoiceOver, which a tab's own modifiers can't,
/// so the button is the one element there.
private struct SlotHider: UIViewRepresentable {
  // swiftlint:disable:next unused_declaration - SwiftUI calls updateUIView again when it changes
  let tabs: [Place]
  // swiftlint:disable:next unused_declaration - SwiftUI calls updateUIView again when it changes
  let window: PhoneWindow
  let moved: (CGFloat) -> Void

  func makeUIView(context: Context) -> Watcher { Watcher() }

  func updateUIView(_ view: Watcher, context: Context) {
    view.moved = moved
    DispatchQueue.main.async { view.hide() }
  }

  final class Watcher: UIView {
    var moved: (CGFloat) -> Void = { _ in }

    override func didMoveToWindow() {
      super.didMoveToWindow()
      DispatchQueue.main.async { [weak self] in self?.hide() }
    }

    override func layoutSubviews() {
      super.layoutSubviews()
      hide()
    }

    func hide() {
      guard let window else { return }

      for bar in Self.tabBars(in: window) {
        for view in Self.all(in: bar) where view.accessibilityLabel == "Visor" {
          view.isAccessibilityElement = false
          view.accessibilityElementsHidden = true
          follow(view, in: window)
        }
      }
    }

    private func follow(_ tab: UIView, in window: UIWindow) {
      let slot = tab.convert(tab.bounds, to: window)
      let button = convert(bounds, to: window)

      guard slot.size == button.size, slot.minY == button.minY, abs(slot.maxX - button.maxX) > 1 else { return }

      let inset = window.bounds.maxX - slot.maxX

      DispatchQueue.main.async { [moved] in moved(inset) }
    }

    private static func tabBars(in view: UIView) -> [UITabBar] {
      if let bar = view as? UITabBar { return [bar] }

      return view.subviews.flatMap { tabBars(in: $0) }
    }

    private static func all(in view: UIView) -> [UIView] {
      [view] + view.subviews.flatMap { all(in: $0) }
    }
  }
}
