import AppKit
@preconcurrency import ScreenCaptureKit
import SwiftUI
import VisorKit
import os

// oxlint-disable-next-line visor/comments -- AppKit's cacheDisplay draws the views again on the main thread and sees only an empty layer where Chromium draws
/// Where a page is on screen, read before it's replaced. The window server has the page drawn already, so its
/// picture is taken from there off the main thread, with a web page's own content in it.
nonisolated struct HistoryShot {
  fileprivate let window: CGWindowID
  fileprivate let windowSize: CGSize
  fileprivate let rect: CGRect
  fileprivate let scale: CGFloat
  fileprivate let isDark: Bool

  // oxlint-disable-next-line visor/comments -- ScreenCaptureKit answers in its own time, by when the window may show the next page
  /// The picture, and the latest it can have been taken.
  @concurrent func take() async -> (picture: HistorySnapshot, at: CFTimeInterval)? {
    guard let image = await HistoryCamera.shared.image(of: self) else { return nil }

    return (HistorySnapshot(image: image, windowRect: rect, scale: scale, isDark: isDark), CACurrentMediaTime())
  }
}

extension HistorySwipeStageView {
  func shot() -> HistoryShot? {
    guard let window, !bounds.isEmpty else { return nil }

    // oxlint-disable-next-line visor/comments -- the window server draws AppKit's toolbar into the window it's over
    // A page runs under the toolbar, which stays in place while the pictures move.
    let rect = convert(bounds, to: nil).intersection(window.contentLayoutRect).integral

    guard rect.width >= 8, rect.height >= 8, !PageCoverView.covers(rect, in: window) else { return nil }

    return HistoryShot(
      window: CGWindowID(window.windowNumber), windowSize: window.frame.size, rect: rect,
      scale: max(window.backingScaleFactor, 1), isDark: isDarkAppearance)
  }
}

// oxlint-disable-next-line visor/comments -- macOS lets an app capture its own windows without the screen recording permission
private actor HistoryCamera {
  static let shared = HistoryCamera()

  private var windows: [CGWindowID: SCWindow] = [:]

  func image(of shot: HistoryShot) async -> CGImage? {
    let configuration = SCStreamConfiguration()

    configuration.sourceRect = CGRect(
      x: shot.rect.minX, y: shot.windowSize.height - shot.rect.maxY, width: shot.rect.width, height: shot.rect.height)
    configuration.width = Int((shot.rect.width * shot.scale).rounded())
    configuration.height = Int((shot.rect.height * shot.scale).rounded())
    configuration.showsCursor = false
    configuration.ignoreShadowsSingleWindow = true
    configuration.includeChildWindows = false

    do {
      guard let window = try await window(of: shot) else { return nil }

      return try await SCScreenshotManager.captureImage(
        contentFilter: SCContentFilter(desktopIndependentWindow: window), configuration: configuration)
    } catch {
      windows[shot.window] = nil
      Log.lifecycle.error("A page's picture couldn't be taken: \(error.localizedDescription, privacy: .public)")

      return nil
    }
  }

  private func window(of shot: HistoryShot) async throws -> SCWindow? {
    if let known = windows[shot.window], known.frame.size == shot.windowSize { return known }

    let content = try await SCShareableContent.currentProcess

    windows = Dictionary(content.windows.map { ($0.windowID, $0) }) { $1 }

    return windows[shot.window]
  }
}

extension View {
  // oxlint-disable-next-line visor/comments -- the window server draws everything in a window into its picture
  /// Keeps what is drawn over a window's pages out of their pictures. SwiftUI drops the mark only once the view's
  /// closing animation has ended.
  func coversPages() -> some View {
    background { PageCover().allowsHitTesting(false).accessibilityHidden(true) }
  }
}

private struct PageCover: NSViewRepresentable {
  func makeNSView(context: Context) -> PageCoverView { PageCoverView() }

  func updateNSView(_ view: PageCoverView, context: Context) {}
}

private final class PageCoverView: NSView {
  private static let shown = NSHashTable<PageCoverView>.weakObjects()

  static func covers(_ rect: CGRect, in window: NSWindow) -> Bool {
    shown.allObjects.contains { $0.window === window && $0.convert($0.bounds, to: nil).intersects(rect) }
  }

  override func viewDidMoveToWindow() {
    super.viewDidMoveToWindow()

    if window == nil { Self.shown.remove(self) } else { Self.shown.add(self) }
  }
}
