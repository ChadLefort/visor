import SwiftUI

#if os(macOS)
  extension View {
    func hint(_ label: String, keys: String? = nil, placement: HintPlacement = .below, shown: Bool = true) -> some View
    {
      modifier(HintTrigger(tip: HintTip(label: label, keys: keys, placement: placement), shown: shown))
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
    @Environment(\.openMenu) private var openMenu

    func body(content: Content) -> some View {
      if openMenu == nil {
        content
          .accessibilityLabel(tip.label)
          .onRestingHover { hovering = $0 && shown }
          .background {
            if hovering { HintAnchor(tip: tip) }
          }
      } else {
        content.environment(\.menuRowKeys, tip.keys)
      }
    }
  }

  // oxlint-disable-next-line visor/comments -- SwiftUI views have no screen frame, so an AppKit view gives one, only while the pointer is over the control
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

  final class HintAnchorView: ClickThroughView {
    var tip: HintTip? {
      didSet { if let tip, tip != oldValue, window != nil { HintPanel.shared.hover(view: self, tip: tip) } }
    }

    override func viewDidMoveToWindow() {
      super.viewDidMoveToWindow()

      if let tip, window != nil { HintPanel.shared.hover(view: self, tip: tip) } else { HintPanel.shared.leave(self) }
    }
  }
#else
  extension View {
    func hint(_ label: String) -> some View { accessibilityLabel(label) }
  }
#endif
