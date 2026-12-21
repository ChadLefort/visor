import AppKit
import SwiftUI

final class PermissionGuide: NSObject, NSWindowDelegate {
  static let shared = PermissionGuide()

  private var panel: NSPanel?
  private var watching: Task<Void, Never>?
  private var closed: (() -> Void)?
  private var pane: URL?
  private var protectedList = false
  private var sawSettings = false
  private var moved = false
  private var placing = false
  private var reopens = 0
  private var goneSince: Date?

  // oxlint-disable-next-line visor/comments -- the backend sees some grants only after it restarts
  /// `reopens`: whether to bring the pane back if Settings closes with the permission still off, which only makes
  /// sense where a grant shows up live.
  func show(_ permission: Permission, reopens: Bool, closed: @escaping () -> Void) {
    close()
    self.closed = closed
    pane = reopens ? permission.pane : nil
    SystemSettings.open(permission.pane)
    protectedList = GuideWords.protectedLists(on: GuideWords.macOS)
    panel = makePanel(GuideWords(permission, on: GuideWords.macOS), level: .floating)
    watching = Task { [weak self] in
      while !Task.isCancelled, let self {
        follow()
        try? await Task.sleep(for: .milliseconds(120))
      }
    }
  }

  #if DEBUG
    // oxlint-disable-next-line visor/comments -- -VisorShow permissionGuide is passed by the screenshot capture scripts
    /// For screenshots: the guide as it would dock, kept behind every other window and with no Settings opened.
    func preview(_ permission: Permission, closed: @escaping () -> Void) {
      close()
      self.closed = closed

      let panel = makePanel(
        GuideWords(permission, on: GuideWords.macOS),
        level: NSWindow.Level(rawValue: Int(CGWindowLevelForKey(.desktopIconWindow)) + 1))

      panel.setFrameOrigin(NSPoint(x: 80, y: 80))
      panel.orderFrontRegardless()
      self.panel = panel
    }
  #endif

  func close() {
    watching?.cancel()
    watching = nil
    SystemSettings.cancel()
    panel?.delegate = nil
    panel?.orderOut(nil)
    panel = nil
    closed = nil
    pane = nil
    sawSettings = false
    moved = false
    reopens = 0
    goneSince = nil
  }

  private func dismiss() {
    let closed = closed

    close()
    closed?()
  }

  func windowDidMove(_ notification: Notification) {
    if !placing { moved = true }
  }

  private func makePanel(_ words: GuideWords, level: NSWindow.Level) -> NSPanel {
    let panel = NSPanel(
      contentRect: .zero, styleMask: [.borderless, .nonactivatingPanel, .fullSizeContentView], backing: .buffered,
      defer: false)
    let host = NSHostingView(rootView: PermissionGuideView(words: words) { [weak self] in self?.dismiss() })

    panel.isFloatingPanel = level == .floating
    panel.level = level
    panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
    panel.isOpaque = false
    panel.backgroundColor = .clear
    panel.hasShadow = true
    panel.hidesOnDeactivate = false
    panel.isReleasedWhenClosed = false
    panel.isMovableByWindowBackground = true
    panel.contentView = host
    panel.setContentSize(host.fittingSize)
    panel.delegate = self

    return panel
  }

  private func follow() {
    guard let panel else { return }

    let look = SystemSettings.look()

    guard let settings = look.frame else { return settingsGone(panel) }

    sawSettings = true
    goneSince = nil

    guard SystemSettings.frontmost, !look.blocked else { return panel.orderOut(nil) }

    let frame = Self.appKit(settings)
    let visible = (NSScreen.screens.first { $0.frame.intersects(frame) } ?? NSScreen.main)?.visibleFrame ?? frame

    placing = true

    if !moved {
      panel.setFrameOrigin(
        SystemSettings.origin(settings: frame, visible: visible, panel: panel.frame.size, protectedList: protectedList))
    }

    panel.orderFrontRegardless()
    placing = false
  }

  private func settingsGone(_ panel: NSPanel) {
    guard sawSettings else { return }

    panel.orderOut(nil)

    guard !SystemSettings.hasWindow(anywhere: true) else { return }

    let gone = goneSince ?? .now

    goneSince = gone

    guard let pane, reopens < 2 else { return dismiss() }

    guard Date.now.timeIntervalSince(gone) >= 1.5 else { return }

    reopens += 1
    sawSettings = false
    goneSince = nil
    SystemSettings.open(pane)
  }

  private static func appKit(_ quartz: CGRect) -> CGRect {
    guard let primary = NSScreen.screens.first else { return quartz }

    return CGRect(
      x: quartz.minX, y: primary.frame.height - quartz.minY - quartz.height, width: quartz.width, height: quartz.height)
  }
}

// oxlint-disable-next-line visor/comments -- macOS 27 renamed the Accessibility list twice and 27.3 refuses dropped tiles
/// What the guide asks for on this macOS. Accessibility's list was renamed on macOS 27.0 and again on 27.3, which also
/// stopped taking dragged tiles; there Visor goes in with the list's + button.
struct GuideWords {
  let instruction: String
  let fallback: String?
  let drag: Bool

  static var macOS: OperatingSystemVersion {
    #if DEBUG
      // oxlint-disable-next-line visor/comments -- -permissionMacOS is passed by the screenshot capture scripts
      // For screenshots: `-permissionMacOS 27.3` shows the guide as that macOS would.
      if let asked = UserDefaults.standard.string(forKey: "permissionMacOS")?.split(separator: ".").compactMap({
        Int($0)
      }), !asked.isEmpty {
        return OperatingSystemVersion(
          majorVersion: asked[0], minorVersion: asked.count > 1 ? asked[1] : 0, patchVersion: 0)
      }
    #endif

    return ProcessInfo.processInfo.operatingSystemVersion
  }

  static func protectedLists(on version: OperatingSystemVersion) -> Bool { at(version, least: 27, 3) }

  init(_ permission: Permission, on version: OperatingSystemVersion) {
    let app = AppTileView.appName
    var list = permission.name

    if permission.id == "accessibility", Self.at(version, least: 27, 0) {
      list = Self.protectedLists(on: version) ? "System & App Protection Override" : "Device Control and Data Access"
    }

    drag = permission.addByHand && !(permission.id == "accessibility" && Self.protectedLists(on: version))

    if drag {
      instruction = "Drag \(app) into the \(list) list above"
      fallback = "Or press + under the list and choose \(app)."
    } else if permission.addByHand {
      instruction = "Press + in \(list) and choose \(app)"
      fallback = nil
    } else {
      instruction = "Turn on \(app) in \(list)"
      fallback = nil
    }
  }

  private static func at(_ version: OperatingSystemVersion, least major: Int, _ minor: Int) -> Bool {
    (version.majorVersion, version.minorVersion) >= (major, minor)
  }
}

private struct PermissionGuideView: View {
  let words: GuideWords
  let dismiss: () -> Void

  var body: some View {
    VStack(alignment: .leading, spacing: 12) {
      HStack(spacing: 10) {
        Image(systemName: words.drag ? "arrow.up" : "hand.point.up.left")
          .font(.system(size: 13, weight: .semibold))
          .foregroundStyle(.tint)

        Text(words.instruction).font(.system(size: 13, weight: .medium)).lineLimit(2)
          .fixedSize(horizontal: false, vertical: true)

        Spacer(minLength: 12)

        Button(action: dismiss) {
          Image(systemName: "xmark").font(.system(size: 11, weight: .semibold)).frame(width: 22, height: 22)
            .contentShape(.circle)
        }
        .buttonStyle(HoverRowStyle(radius: 6))
        .foregroundStyle(.secondary)
        .hint("Dismiss")
      }

      if words.drag {
        AppTile().frame(height: 44)

        Text(words.fallback ?? "").font(.system(size: 12)).foregroundStyle(.secondary)
      }
    }
    .padding(.horizontal, 18)
    .padding(.vertical, words.drag ? 16 : 14)
    .frame(width: words.drag ? 480 : nil)
    .fixedSize(horizontal: !words.drag, vertical: true)
    .glassEffect(.regular, in: .rect(cornerRadius: 20))
  }
}
