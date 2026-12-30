import AppKit
import SwiftUI
import VisorKit

enum SidebarSectionInsets {
  static let pane = Space.sm
  static let header = Space.xs
}

struct FocusedPlaceMark: View {
  let place: Place
  let settings: Bool
  @Environment(\.appearsActive) private var active
  @Environment(\.colorSchemeContrast) private var contrast

  var body: some View {
    let title = settings ? "Settings" : place.title

    Group {
      if !settings, let mark = place.mark {
        mark.image.renderingMode(.template).resizable().scaledToFit().frame(width: 15, height: 15)
      } else {
        Image(systemName: settings ? "gearshape" : place.symbol).font(.system(size: 14, weight: .medium))
      }
    }
    .foregroundStyle(PaneLook.ring(active: active, strong: contrast == .increased))
    .frame(width: 28, height: 28)
    .padding(.leading, Space.xs)
    .help("The focused pane shows \(title)")
    .accessibilityElement()
    .accessibilityLabel("Focused pane, \(title)")
    .transition(.opacity)
  }
}

extension View {
  func sidebarScroll(_ key: String) -> some View { background { SidebarScrollProbe(key: key) } }
}

private enum SidebarScrolls {
  static var offsets: [String: CGFloat] = [:]
}

private struct SidebarScrollProbe: NSViewRepresentable {
  let key: String

  func makeNSView(context: Context) -> SidebarScrollView { SidebarScrollView(key: key) }

  func updateNSView(_ view: SidebarScrollView, context: Context) { view.show(key) }
}

private final class SidebarScrollView: ClickThroughView {
  private var key: String
  private weak var scroll: NSScrollView?
  private var observers: [NSObjectProtocol] = []
  private var restoring = true

  init(key: String) {
    self.key = key
    super.init(frame: .zero)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { nil }

  isolated deinit { stop() }

  override func viewDidMoveToWindow() {
    super.viewDidMoveToWindow()

    if window == nil { stop() } else { attach() }
  }

  override func layout() {
    super.layout()
    attach()
  }

  private func attach() {
    guard scroll == nil, let found = scrollViewBehind() else { return }

    let center = NotificationCenter.default

    scroll = found
    found.contentView.postsBoundsChangedNotifications = true
    found.documentView?.postsFrameChangedNotifications = true
    observers = [
      center.addObserver(forName: NSView.boundsDidChangeNotification, object: found.contentView, queue: .main) {
        [weak self] _ in
        MainActor.assumeIsolated { self?.remember() }
      },
      center.addObserver(forName: NSView.frameDidChangeNotification, object: found.documentView, queue: .main) {
        [weak self] _ in
        MainActor.assumeIsolated { self?.restore() }
      },
    ]
    restore()
  }

  func show(_ next: String) {
    guard next != key else { return }

    key = next
    restoring = true

    if SidebarScrolls.offsets[next] == nil, let clip = scroll?.contentView {
      clip.scroll(to: CGPoint(x: clip.bounds.origin.x, y: 0))
      scroll?.reflectScrolledClipView(clip)
    }

    restore()
  }

  private func restore() {
    guard restoring, let scroll, let document = scroll.documentView else { return }

    guard let wanted = SidebarScrolls.offsets[key] else {
      restoring = false

      return
    }

    let clip = scroll.contentView

    guard document.frame.height - clip.bounds.height + scroll.contentInsets.bottom >= wanted else { return }

    restoring = false
    clip.scroll(to: CGPoint(x: clip.bounds.origin.x, y: wanted))
    scroll.reflectScrolledClipView(clip)
  }

  private func remember() {
    guard !restoring, let scroll else { return }

    let offset = scroll.contentView.bounds.origin.y

    SidebarScrolls.offsets[key] = offset > 0 ? offset : nil
  }

  private func stop() {
    for observer in observers { NotificationCenter.default.removeObserver(observer) }

    observers = []
    scroll = nil
  }
}
