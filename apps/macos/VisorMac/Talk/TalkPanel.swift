import AppKit
import SwiftUI

@Observable
final class TalkPanel {
  static let shared = TalkPanel()

  static let size = CGSize(width: 620, height: 520)
  static let lift: CGFloat = 120
  static let margin: CGFloat = 40

  var listener: MascotRequest? {
    didSet {
      guard (listener == nil) != (oldValue == nil) else { return }

      if listener == nil { hide() } else { show() }
    }
  }

  var drawer: MascotRequest?

  @ObservationIgnored private var panel: ListenerPanel?
  @ObservationIgnored private var hiding: Task<Void, Never>?

  private func show() {
    guard !AppModel.shared.signedOut else {
      listener = nil
      return
    }

    hiding?.cancel()

    let panel = panel ?? ListenerPanel(content: NSHostingView(rootView: ListenerRoot().sceneRoot(AppModel.shared)))

    self.panel = panel

    if !panel.isVisible { panel.setFrame(Self.frame(), display: false) }

    panel.orderFrontRegardless()
    TalkHotKey.takeEscape(true)
  }

  private func hide() {
    TalkHotKey.takeEscape(false)
    hiding = Task {
      try? await Task.sleep(for: .milliseconds(320))

      guard !Task.isCancelled, listener == nil else { return }

      panel?.orderOut(nil)
    }
  }

  private static func frame() -> NSRect {
    let pointer = NSEvent.mouseLocation
    let screen = NSScreen.screens.first { NSMouseInRect(pointer, $0.frame, false) } ?? NSScreen.main
    let area = screen?.visibleFrame ?? NSRect(origin: .zero, size: size)

    return NSRect(
      x: area.midX - size.width / 2, y: area.minY + lift - margin, width: size.width, height: size.height)
  }
}

// oxlint-disable-next-line visor/comments -- AppKit non-activating panel takes clicks without the keyboard
/// A non-activating panel's buttons still take clicks.
private final class ListenerPanel: NSPanel {
  init(content: NSView) {
    super.init(
      contentRect: .zero, styleMask: [.borderless, .nonactivatingPanel, .fullSizeContentView], backing: .buffered,
      defer: false)
    isFloatingPanel = true
    level = .floating
    collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .ignoresCycle]
    hidesOnDeactivate = false
    becomesKeyOnlyIfNeeded = true
    isOpaque = false
    backgroundColor = .clear
    hasShadow = false
    isReleasedWhenClosed = false
    contentView = content
  }

  override var canBecomeKey: Bool { false }

  override var canBecomeMain: Bool { false }
}

private struct ListenerRoot: View {
  @Environment(AppModel.self) private var app
  @Environment(TalkPanel.self) private var talkPanel
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  var body: some View {
    let request = talkPanel.listener

    ZStack(alignment: .bottom) {
      if let request, !app.signedOut {
        TalkListener(request: request)
          .transition(
            reduceMotion
              ? .opacity
              : .offset(y: 14).combined(with: .scale(scale: 0.96, anchor: .bottom)).combined(
                with: .opacity))
      }
    }
    .padding(TalkPanel.margin)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottom)
    .animation(
      reduceMotion ? .easeOut(duration: 0.2) : .smooth(duration: 0.28, extraBounce: 0.15), value: request == nil)
  }
}
