import SwiftUI
import VisorKit

/// Sentinel's round button beside the tabs. A tap opens the new chat composer to type, and holding it
/// talks: Sentinel opens listening and sends what was said when it's let go.
///
/// A system tab can't report a long press, so this sits over the `.prominent` tab, which stays in the
/// bar to hold its place: without it the bar stretches across the slot.
struct SentinelButton: View {
  @Environment(AppModel.self) private var app
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var touching = false
  // Down while a finger is, and reset when the system cancels the touch, which skips `onEnded`.
  @GestureState private var pressed = false
  @State private var waiting: Task<Void, Never>?

  /// The prominent tab's frame on an iPhone 17: 62 points round, 21 in from the screen's right and
  /// bottom edges, as the tab bar floats.
  static let side: CGFloat = 62
  static let inset: CGFloat = 21
  private static let holdAfter = Duration.milliseconds(350)

  var body: some View {
    SentinelMark(halo: 0)
      .frame(width: 36, height: 36)
      .frame(width: Self.side, height: Self.side)
      .glassEffect(Palette.glass, in: .circle)
      .scaleEffect(touching && !reduceMotion ? 1.08 : 1)
      .animation(.snappy, value: touching)
      .contentShape(.circle)
      .gesture(
        DragGesture(minimumDistance: 0)
          .updating($pressed) { _, state, _ in state = true }
          .onChanged { _ in press() }
          .onEnded { _ in lift() }
      )
      .onChange(of: pressed) { _, down in
        guard !down else { return }

        // After `onEnded` has had its turn, so only a cancelled touch is still down here.
        Task { if touching { cancel() } }
      }
      .sensoryFeedback(.impact(weight: .medium), trigger: app.sentinelHeld) { _, held in held }
      .accessibilityElement()
      .accessibilityLabel("Ask Visor")
      .accessibilityAddTraits(.isButton)
      .accessibilityIdentifier("sentinel-button")
      .accessibilityAction { type() }
      .accessibilityAction(named: "Type") { type() }
      // VoiceOver can't hold, so Talk listens until a pause, as the Action button's ask does.
      .accessibilityAction(named: "Talk") {
        app.sentinelCalled += 1
        app.sentinelOpen = true
      }
      .background(SlotHider(tabs: app.tabs))
  }

  private func press() {
    guard !touching else { return }

    touching = true
    waiting = Task {
      try? await Task.sleep(for: Self.holdAfter)

      guard !Task.isCancelled else { return }

      app.sentinelHeld = true
      app.sentinelOpen = true
    }
  }

  private func lift() {
    touching = false
    waiting?.cancel()

    if app.sentinelHeld {
      app.sentinelHeld = false
    } else {
      type()
    }
  }

  private func cancel() {
    touching = false
    waiting?.cancel()
    app.sentinelHeld = false
  }

  private func type() {
    if app.compose == nil { app.compose = NewChatRequest() }
  }
}

/// Takes the `.prominent` tab under the button out of VoiceOver, which a tab's own modifiers can't,
/// so the button is the one element there.
private struct SlotHider: UIViewRepresentable {
  /// The bar draws its tabs again when they change, so they're hidden again then.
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

      for view in Self.all(in: bar) where view.accessibilityLabel == "Sentinel" {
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
