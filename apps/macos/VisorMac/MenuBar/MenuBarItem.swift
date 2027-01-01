import AppKit
import Observation
import SwiftUI
import VisorKit

// oxlint-disable-next-line visor/comments -- SwiftUI's MenuBarExtra sets its icon again each time AppKit copies it, which asks for the next copy, so it would redraw every frame
final class MenuBarItem: NSObject, NSWindowDelegate {
  static let shared = MenuBarItem()

  private var item: NSStatusItem?
  private var panel: MenuBarPanel?

  func show(_ app: AppModel) {
    let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)

    item.button?.target = self
    item.button?.action = #selector(toggle)
    item.button?.sendAction(on: .leftMouseDown)
    self.item = item

    Task {
      for await (count, theme) in Observations({ (app.live.needs.rows.count, ThemeStore.shared.theme) }) {
        draw(count: count, theme: theme)
      }
    }
  }

  private func draw(count: Int, theme: VisorTheme) {
    guard let button = item?.button else { return }

    button.image = Self.mark(theme)
    button.title = count > 0 ? "\(count)" : ""
    button.imagePosition = count > 0 ? .imageLeading : .imageOnly
    button.setAccessibilityLabel(count > 0 ? "Visor, \(count) need you" : "Visor")
  }

  @objc private func toggle() {
    if let panel { panel.close() } else { open() }
  }

  private func open() {
    guard let button = item?.button, let bar = button.window else { return }

    let under = bar.convertToScreen(button.convert(button.bounds, to: nil))
    let panel = MenuBarPanel(under: under, on: bar.screen) { [weak self] in self?.panel?.close() }

    panel.delegate = self
    self.panel = panel
    panel.makeKeyAndOrderFront(nil)

    // oxlint-disable-next-line visor/comments -- NSStatusBarButton drops its highlight when the press that opened the window ends
    DispatchQueue.main.async { button.highlight(self.panel != nil) }
  }

  func windowDidResignKey(_ notification: Notification) { panel?.close() }

  func windowWillClose(_ notification: Notification) {
    panel = nil
    item?.button?.highlight(false)
  }

  private static var marks: [VisorTheme: NSImage] = [:]

  private static func mark(_ theme: VisorTheme) -> NSImage {
    if let drawn = marks[theme] { return drawn }

    // oxlint-disable-next-line visor/comments -- menu bar icons are 16 pt, centred on the count's line box, which sits above the digits' middle, so a taller image draws the mark half a point low
    let renderer = ImageRenderer(
      content: MascotMark(halo: 0).frame(width: 16, height: 16).padding(.top, 1).frame(width: 16, height: 17))

    renderer.scale = 2

    let drawn = renderer.nsImage ?? NSImage()

    marks[theme] = drawn

    return drawn
  }
}

final class MenuBarPanel: NSPanel {
  private static let radius: CGFloat = 16

  private let under: NSRect
  private let area: NSRect

  init(under: NSRect, on screen: NSScreen?, close: @escaping () -> Void) {
    self.under = under
    area = screen?.visibleFrame ?? under
    super.init(
      contentRect: .zero, styleMask: [.borderless, .nonactivatingPanel, .fullSizeContentView], backing: .buffered,
      defer: false)
    level = .popUpMenu
    collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .ignoresCycle]
    hidesOnDeactivate = false
    isOpaque = false
    backgroundColor = .clear
    isReleasedWhenClosed = false

    let host = NSHostingView(
      rootView: MenuBarContent(close: close).fixedSize()
        .onGeometryChange(for: CGSize.self) {
          $0.size
        } action: { [weak self] in
          self?.fit($0)
        }
        .sceneRoot(AppModel.shared))
    let glass = NSGlassEffectView()

    // oxlint-disable-next-line visor/comments -- a hosting view without sizing options measures zero, and NSGlassEffectView doubles when it grows from zero mid-layout, so this measures first
    fit(host.fittingSize)
    host.sizingOptions = []
    glass.cornerRadius = Self.radius
    glass.contentView = host
    contentView = rounded(glass)
  }

  override var canBecomeKey: Bool { true }

  override func cancelOperation(_ sender: Any?) { close() }

  // oxlint-disable-next-line visor/comments -- the window's shadow follows what the content view draws, and the glass alone leaves it squarer corners
  private func rounded(_ glass: NSView) -> NSView {
    let mask = NSView(frame: NSRect(origin: .zero, size: frame.size))

    mask.wantsLayer = true
    mask.layer?.cornerRadius = Self.radius
    mask.layer?.cornerCurve = .continuous
    mask.layer?.masksToBounds = true
    glass.frame = mask.bounds
    glass.autoresizingMask = [.width, .height]
    mask.addSubview(glass)

    return mask
  }

  private func fit(_ size: CGSize) {
    let x = min(max(under.minX, area.minX), area.maxX - size.width)

    setFrame(NSRect(x: x, y: under.minY - size.height, width: size.width, height: size.height), display: true)
    invalidateShadow()
  }
}
