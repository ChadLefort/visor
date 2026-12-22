#if os(macOS)
  import AppKit
  import SwiftUI
  import VisorKit

  enum VimArea: Hashable, Sendable {
    case rail
    case sidebar
    case pane(PaneID)
    case content
    case inspector
    case drawer
    case popover
    case toolbar
  }

  extension View {
    func vimArea(_ area: VimArea, dims: Bool = true) -> some View {
      modifier(VimAreaModifier(area: area, dims: dims))
    }

    func vimLandingDim(_ area: VimArea) -> some View {
      modifier(VimLandingDimModifier(area: area))
    }
  }

  private struct VimAreaModifier: ViewModifier {
    let area: VimArea
    let dims: Bool

    func body(content: Content) -> some View {
      content
        .background { VimAreaAnchor(area: area) }
        .environment(\.vimArea, area)
        .modifier(ConditionalDim(area: area, enabled: dims))
    }
  }

  private struct ConditionalDim: ViewModifier {
    let area: VimArea
    let enabled: Bool

    @ViewBuilder
    func body(content: Content) -> some View {
      if enabled { content.vimLandingDim(area) } else { content }
    }
  }

  private struct VimLandingDimModifier: ViewModifier {
    let area: VimArea
    @Environment(\.vimKeys) private var vim
    @Environment(\.accessibilityReduceMotion) private var still

    func body(content: Content) -> some View {
      let dimmed = vim?.isDimmed(area) == true
      let landing = VimLanding.shared

      content
        .opacity(dimmed ? landing.opacity : 1)
        .animation(still ? nil : .easeInOut(duration: landing.duration), value: dimmed)
    }
  }

  private struct VimAreaAnchor: NSViewRepresentable {
    let area: VimArea
    @Environment(\.vimKeys) private var vim

    func makeNSView(context: Context) -> VimAreaAnchorView { VimAreaAnchorView(area: area, keys: vim) }

    func updateNSView(_ view: VimAreaAnchorView, context: Context) { view.setArea(area) }
  }

  final class VimAreaAnchorView: NSView {
    private(set) var area: VimArea
    private let keys: (any VimKeys)?

    init(area: VimArea, keys: (any VimKeys)?) {
      self.area = area
      self.keys = keys
      super.init(frame: .zero)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { nil }

    override func hitTest(_ point: NSPoint) -> NSView? { nil }

    func setArea(_ next: VimArea) {
      guard next != area else { return }

      area = next

      if window != nil { keys?.register(self, for: area) }
    }

    override func viewDidMoveToWindow() {
      super.viewDidMoveToWindow()

      if window != nil {
        keys?.register(self, for: area)
      } else {
        keys?.unregister(self)
      }
    }
  }
#endif
