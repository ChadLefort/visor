import AppKit
import SwiftUI
import VisorKit

// oxlint-disable-next-line visor/comments -- a hosting view taken out of its parent loses its SwiftUI state, even if put back, so each transcript is added to the stage once, then hidden
final class TranscriptDeck {
  private(set) lazy var stage = TranscriptStage { [weak self] in self?.placeShown() }
  private var shown: KeptTranscript?
  private weak var slot: TranscriptSlot?

  // oxlint-disable-next-line visor/comments -- SwiftUI updates a replaced view once more before taking it down, so a slot another took over from shows nothing; `seen` is the page's visibility
  func show<Parts: AnyObject>(
    _ scroll: TranscriptScroll, in slot: TranscriptSlot, seen: Bool,
    make: (WindowVisibility) -> (TranscriptController, Parts)
  ) -> (controller: TranscriptController, parts: Parts)? {
    guard !slot.left else { return nil }

    if self.slot !== slot {
      self.slot?.left = true
      self.slot = slot
    }

    if shown?.scroll !== scroll {
      let kept = RestingTranscripts.shared.take(scroll, for: self)

      if let shown { RestingTranscripts.shared.rest(shown) }

      shown = kept
    }

    if let shown, let parts = shown.parts as? Parts {
      shown.show(seen: seen)
      place(slot)

      return (shown.controller, parts)
    }

    let visibility = WindowVisibility()

    visibility.visible = seen

    let (controller, parts) = make(visibility)

    shown = KeptTranscript(scroll: scroll, controller: controller, parts: parts, seen: visibility, deck: self)
    stage.addChild(controller)
    stage.view.addSubview(controller.view)
    place(slot)

    return (controller, parts)
  }

  func leave(_ slot: TranscriptSlot) {
    guard self.slot === slot else { return }

    if let shown { RestingTranscripts.shared.rest(shown) }

    shown = nil
    self.slot = nil
  }

  func place(_ slot: TranscriptSlot) {
    guard let transcript = showing(in: slot), let window = slot.window, window === stage.view.window else { return }

    let frame = stage.view.convert(slot.bounds, from: slot)

    if transcript.controller.view.frame != frame { transcript.controller.view.frame = frame }
  }

  func hit(_ point: NSPoint, in slot: TranscriptSlot) -> NSView? {
    guard let view = showing(in: slot)?.controller.view, let parent = view.superview else { return nil }

    return view.hitTest(parent.convert(point, from: nil))
  }

  func removeAll() {
    if let shown {
      shown.rest()
      RestingTranscripts.shared.dismiss(shown)
    }

    shown = nil
    RestingTranscripts.shared.dropAll(of: self)
  }

  private func showing(in slot: TranscriptSlot) -> KeptTranscript? { self.slot === slot ? shown : nil }

  private func placeShown() {
    if let slot { place(slot) }
  }
}

final class TranscriptStage: NSViewController {
  private let laidOut: () -> Void

  init(laidOut: @escaping () -> Void) {
    self.laidOut = laidOut
    super.init(nibName: nil, bundle: nil)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { nil }

  override func loadView() { view = NSView() }

  override func viewDidLayout() {
    super.viewDidLayout()
    laidOut()
  }
}

// oxlint-disable-next-line visor/comments -- the transcript lies on the page's stage, behind what covers it; AppKit takes any view of the window as a hit, so this slot passes presses to it
final class TranscriptSlot: NSView {
  weak var deck: TranscriptDeck?
  fileprivate var left = false

  override func layout() {
    super.layout()
    deck?.place(self)
  }

  override func viewDidMoveToWindow() {
    super.viewDidMoveToWindow()
    deck?.place(self)
  }

  override func hitTest(_ point: NSPoint) -> NSView? {
    guard let superview else { return nil }

    return deck?.hit(superview.convert(point, to: nil), in: self)
  }
}

private struct TranscriptStageView: NSViewControllerRepresentable {
  let deck: TranscriptDeck

  func makeCoordinator() -> TranscriptDeck { deck }

  func makeNSViewController(context: Context) -> TranscriptStage { deck.stage }

  func updateNSViewController(_ stage: TranscriptStage, context: Context) {}

  // oxlint-disable-next-line visor/comments -- without an answer AppKit adds up the constraints of every row to find the stage's size
  func sizeThatFits(
    _ proposal: ProposedViewSize, nsViewController: TranscriptStage, context: Context
  ) -> CGSize? {
    proposal.replacingUnspecifiedDimensions(by: .zero)
  }

  static func dismantleNSViewController(_ stage: TranscriptStage, coordinator: TranscriptDeck) {
    coordinator.removeAll()
  }
}

extension EnvironmentValues {
  @Entry var transcriptDeck: TranscriptDeck?
}

extension View {
  // oxlint-disable-next-line visor/comments -- SwiftUI drops a view's AppKit views when its id changes, so this goes around what changes with the chat; `covered` hides them with their pane
  func keepsTranscripts(covered: Bool = false) -> some View { modifier(TranscriptsKept(covered: covered)) }
}

private struct TranscriptsKept: ViewModifier {
  let covered: Bool
  @State private var deck = TranscriptDeck()

  func body(content: Content) -> some View {
    // oxlint-disable-next-line visor/comments -- an id on a SwiftUI view also rebuilds the modifiers around it, up to the next container, so this stack keeps the stage in the window
    ZStack { content }
      .environment(\.transcriptDeck, deck)
      .background {
        TranscriptStageView(deck: deck)
          .ignoresSafeArea(edges: .vertical)
          .opacity(covered ? 0 : 1)
          .accessibilityHidden(covered)
          .allowsHitTesting(false)
      }
  }
}
