import AppKit
import SwiftUI

extension View {
  func followsWindowVisibility() -> some View { modifier(FollowsWindowVisibility()) }
}

private struct FollowsWindowVisibility: ViewModifier {
  @State private var visibility = WindowVisibility()

  func body(content: Content) -> some View {
    content
      .environment(\.windowVisibility, visibility)
      .background { WindowWatch(visibility: visibility) }
  }
}

private struct WindowWatch: NSViewRepresentable {
  let visibility: WindowVisibility

  func makeNSView(context: Context) -> WatchView { WatchView(visibility) }

  func updateNSView(_ view: WatchView, context: Context) {}
}

private final class WatchView: NSView {
  private let visibility: WindowVisibility
  private var observer: NSObjectProtocol?

  init(_ visibility: WindowVisibility) {
    self.visibility = visibility
    super.init(frame: .zero)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { nil }

  override func viewDidMoveToWindow() {
    super.viewDidMoveToWindow()
    observer.map(NotificationCenter.default.removeObserver)
    observer = nil

    guard let window else { return }

    observer = NotificationCenter.default.addObserver(
      forName: NSWindow.didChangeOcclusionStateNotification, object: window, queue: .main
    ) { [weak self] _ in
      MainActor.assumeIsolated { self?.read() }
    }
    read()
  }

  // oxlint-disable-next-line visor/comments -- AppKit's occlusion state
  // No part of a window shows under other windows, minimized, hidden with its app or on another Space.
  private func read() {
    guard let window else { return }

    let visible = window.occlusionState.contains(.visible)

    if visibility.visible != visible { visibility.visible = visible }
  }
}
