#if os(macOS)
  import AppKit
  import SwiftUI
  import VisorKit

  struct TextVimRegistration {
    var kind: PromptKind = .field
    var multiline = false
    var styled = true
    var leader = false
    var shell = false
    var canSend: (() -> Bool)?
    var onSend: (() -> Void)?
    var onLeave: (() -> Void)?
    var onScroll: ((VimMotion) -> Void)?
    var onStopShell: (() -> Void)?
    var onStash: (() -> Void)?
    var onPickerMove: ((PromptAction.Move, Int?) -> Void)?
    var onPickerClose: (() -> Void)?
  }

  extension View {
    func vimTextField(_ registration: TextVimRegistration = TextVimRegistration()) -> some View {
      background { TextVimAnchor(registration: registration) }
    }

    func vimDrawsOwnRowRing() -> some View {
      background { VimOwnRowRingMarker() }
    }
  }

  private struct TextVimAnchor: NSViewRepresentable {
    let registration: TextVimRegistration
    @Environment(\.vimKeys) private var vim

    func makeNSView(context: Context) -> TextVimAnchorView {
      TextVimAnchorView(registration: registration, keys: vim)
    }

    func updateNSView(_ view: TextVimAnchorView, context: Context) { view.registration = registration }
  }

  final class TextVimAnchorView: NSView {
    var registration: TextVimRegistration
    private let keys: (any VimKeys)?

    init(registration: TextVimRegistration, keys: (any VimKeys)?) {
      self.registration = registration
      self.keys = keys
      super.init(frame: .zero)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { nil }

    override func hitTest(_ point: NSPoint) -> NSView? { nil }

    override func viewDidMoveToWindow() {
      super.viewDidMoveToWindow()

      if window != nil { keys?.register(self) } else { keys?.unregister(self) }
    }
  }

  private struct VimOwnRowRingMarker: NSViewRepresentable {
    func makeNSView(context: Context) -> VimOwnRowRingView { VimOwnRowRingView() }

    func updateNSView(_ view: VimOwnRowRingView, context: Context) {}
  }

  final class VimOwnRowRingView: NSView {
    private static var markers: [WeakMarker] = []

    private struct WeakMarker {
      weak var view: VimOwnRowRingView?
    }

    override func hitTest(_ point: NSPoint) -> NSView? { nil }

    override func viewDidMoveToWindow() {
      super.viewDidMoveToWindow()
      Self.markers.removeAll { $0.view == nil || $0.view === self }

      if window != nil { Self.markers.append(WeakMarker(view: self)) }
    }

    static func contains(_ view: NSView) -> Bool {
      guard let window = view.window else { return false }

      markers.removeAll { $0.view == nil }

      let target = (view as? NSTableView)?.enclosingScrollView ?? view
      let frame = target.convert(target.bounds, to: nil)

      guard !frame.isEmpty else { return false }

      let center = CGPoint(x: frame.midX, y: frame.midY)

      return markers.contains { entry in
        guard let marker = entry.view, marker.window === window, !marker.isHiddenOrHasHiddenAncestor else {
          return false
        }

        return marker.convert(marker.bounds, to: nil).insetBy(dx: -4, dy: -4).contains(center)
      }
    }
  }
#endif
