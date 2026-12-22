import SwiftUI
import VisorKit

extension View {
  func hint(_ label: String, action: String, placement: HintPlacement = .below) -> some View {
    modifier(ActionHint(label: label, action: action, placement: placement))
  }

  func hint(_ label: String, keys: String? = nil, placement: HintPlacement = .below, shown: Bool = true) -> some View {
    modifier(HintTrigger(tip: HintTip(label: label, keys: keys, placement: placement), shown: shown))
  }
}

private struct ActionHint: ViewModifier {
  let label: String
  let action: String
  let placement: HintPlacement
  @Environment(Keyboard.self) private var keyboard

  func body(content: Content) -> some View {
    content.hint(label, keys: keyboard.preferences.keys.labels(action).first, placement: placement)
  }
}

enum HintPlacement {
  case below
  case beside
}

struct HintTip: Equatable {
  let label: String
  let keys: String?
  var placement = HintPlacement.below
}

private struct HintTrigger: ViewModifier {
  let tip: HintTip
  let shown: Bool
  @State private var hovering = false

  func body(content: Content) -> some View {
    content
      .accessibilityLabel(tip.label)
      .onHover { hovering = $0 && shown }
      .background {
        if hovering { HintAnchor(tip: tip) }
      }
  }
}

// oxlint-disable-next-line visor/comments -- SwiftUI views have no screen frame; an AppKit view in place gives one
/// Exists only while the pointer is over the control, so idle controls carry no AppKit view.
private struct HintAnchor: NSViewRepresentable {
  let tip: HintTip

  func makeNSView(context: Context) -> HintAnchorView { HintAnchorView() }

  func updateNSView(_ view: HintAnchorView, context: Context) {
    view.tip = tip
  }

  static func dismantleNSView(_ view: HintAnchorView, coordinator: ()) {
    HintPanel.shared.leave(view)
  }
}

final class HintAnchorView: NSView {
  var tip: HintTip? {
    didSet { if let tip, tip != oldValue, window != nil { HintPanel.shared.hover(view: self, tip: tip) } }
  }

  override func viewDidMoveToWindow() {
    super.viewDidMoveToWindow()

    if let tip, window != nil { HintPanel.shared.hover(view: self, tip: tip) } else { HintPanel.shared.leave(self) }
  }

  override func hitTest(_ point: NSPoint) -> NSView? { nil }
}
