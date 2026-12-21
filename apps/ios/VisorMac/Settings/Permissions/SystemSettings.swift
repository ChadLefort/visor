import AppKit

enum SystemSettings {
  struct Window {
    let pid: pid_t
    let layer: Int
    let alpha: Double
    // oxlint-disable-next-line visor/comments -- CGWindowList reports bounds from the top left of the primary display
    /// Quartz coordinates: from the top left of the primary display.
    let frame: CGRect
    let isSettings: Bool
    let isSystemPrompt: Bool
    let isChrome: Bool
  }

  struct Look: Equatable {
    var frame: CGRect?
    var blocked = false
  }

  static let bundleID = "com.apple.systempreferences"

  private static let promptOwners: Set = [
    "SecurityAgent", "CoreServicesUIAgent", "LocalAuthenticationUIAgent", "UniversalAccessAuthWarn",
    "Open and Save Panel Service", "UserNotificationCenter",
  ]
  private static let chromeOwners: Set = [
    "Window Server", "Dock", "Control Center", "SystemUIServer", "Notification Center",
  ]
  private static var request = 0

  static var frontmost: Bool { NSWorkspace.shared.frontmostApplication?.bundleIdentifier == bundleID }

  private static var running: NSRunningApplication? {
    NSRunningApplication.runningApplications(withBundleIdentifier: bundleID).first
  }

  static func look() -> Look {
    let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID)
    let pid = running?.processIdentifier
    let read = (windows as? [[CFString: Any]] ?? []).compactMap { window -> Window? in
      guard let frame = frame(of: window) else { return nil }

      let owner = window[kCGWindowOwnerName] as? String ?? ""
      let ownerPID = window[kCGWindowOwnerPID] as? pid_t ?? 0

      return Window(
        pid: ownerPID, layer: window[kCGWindowLayer] as? Int ?? 0, alpha: window[kCGWindowAlpha] as? Double ?? 1,
        frame: frame, isSettings: ownerPID == pid || owner == "System Settings",
        isSystemPrompt: promptOwners.contains(owner), isChrome: chromeOwners.contains(owner))
    }

    return analyze(
      read, selfPID: ProcessInfo.processInfo.processIdentifier, modalLayer: Int(CGWindowLevelForKey(.modalPanelWindow)))
  }

  static func analyze(_ windows: [Window], selfPID: pid_t, modalLayer: Int) -> Look {
    var look = Look()
    let main = windows.enumerated()
      .filter { $1.isSettings && $1.layer == 0 && $1.alpha > 0.01 && $1.frame.width >= 300 && $1.frame.height >= 200 }
      .max { $0.element.frame.width * $0.element.frame.height < $1.element.frame.width * $1.element.frame.height }

    look.frame = main?.element.frame

    var settingsWindows = 0

    for (index, window) in windows.enumerated()
    where window.alpha > 0.01 && window.frame.width >= 100 && window.frame.height >= 60 {
      if window.isSettings {
        if (0..<24).contains(window.layer) {
          settingsWindows += 1
          look.blocked = look.blocked || window.layer > 0
        }
      } else if window.isSystemPrompt, window.layer >= 0 {
        look.blocked = true
      } else if let main, !window.isChrome, window.pid != selfPID, window.frame.intersects(main.element.frame) {
        look.blocked = look.blocked || window.layer == modalLayer || (window.layer == 0 && index < main.offset)
      }
    }

    look.blocked = look.blocked || settingsWindows > 1

    return look
  }

  // oxlint-disable-next-line visor/comments -- macOS 27.3 puts confirm buttons along the bottom of Settings and its sheets
  /// Where the guide goes, in AppKit coordinates. From macOS 27.3 Settings and its sheets keep their confirm buttons
  /// along the bottom, so there the guide sits above Settings, else below it, else near the top of the screen.
  static func origin(settings: CGRect, visible: CGRect, panel: CGSize, protectedList: Bool) -> CGPoint {
    let margin = 8.0
    let xs = (visible.minX + margin)...(max(visible.minX + margin, visible.maxX - panel.width - margin))
    let ys = (visible.minY + margin)...(max(visible.minY + margin, visible.maxY - panel.height - margin))

    guard protectedList else {
      return CGPoint(x: (settings.maxX - panel.width - 16).clamped(to: xs), y: (settings.minY + 16).clamped(to: ys))
    }

    let x = (settings.midX - panel.width / 2).clamped(to: xs)
    let above = settings.maxY + 12
    let below = settings.minY - panel.height - 12

    if ys.contains(above) { return CGPoint(x: x, y: above) }

    if ys.contains(below) { return CGPoint(x: x, y: below) }

    let top = (visible.maxY - panel.height - 12).clamped(to: ys)

    return CGPoint(x: x, y: top < settings.minY + min(120, settings.height) ? ys.upperBound : top)
  }

  static func hasWindow(anywhere: Bool) -> Bool {
    guard let pid = running?.processIdentifier else { return false }

    let options: CGWindowListOption = anywhere ? .optionAll : [.optionOnScreenOnly, .excludeDesktopElements]
    let windows = CGWindowListCopyWindowInfo(options, kCGNullWindowID) as? [[CFString: Any]] ?? []

    return windows.contains { window in
      guard window[kCGWindowOwnerPID] as? pid_t == pid, window[kCGWindowLayer] as? Int == 0,
        let frame = frame(of: window)
      else { return false }

      return frame.width >= 300 && frame.height >= 200
    }
  }

  private static func frame(of window: [CFString: Any]) -> CGRect? {
    (window[kCGWindowBounds] as? NSDictionary).flatMap { CGRect(dictionaryRepresentation: $0 as CFDictionary) }
  }

  // oxlint-disable-next-line visor/comments -- System Settings drops a pane URL on a cold launch and restores its last pane
  /// Opens `pane`. A Settings window left on another Space would pull the screen there, so that Settings quits and
  /// opens fresh here; and a Settings that wasn't running drops the URL while it restores its last pane, so the URL
  /// goes again once its window is up.
  static func open(_ pane: URL, mayQuit: Bool = true) {
    request += 1

    let asked = request
    let settings = running

    if mayQuit, let settings, !hasWindow(anywhere: false), hasWindow(anywhere: true) {
      settings.terminate()

      Task {
        for _ in 0..<40 where !settings.isTerminated { try? await Task.sleep(for: .milliseconds(50)) }

        if asked == request { open(pane, mayQuit: false) }
      }

      return
    }

    NSWorkspace.shared.open(pane)

    guard settings == nil else { return }

    Task {
      for _ in 0..<100 where asked == request && !hasWindow(anywhere: false) {
        try? await Task.sleep(for: .milliseconds(100))
      }

      for delay in [0.35, 0.85] where asked == request && hasWindow(anywhere: false) {
        try? await Task.sleep(for: .seconds(delay))

        if asked == request { NSWorkspace.shared.open(pane) }
      }
    }
  }

  static func cancel() { request += 1 }
}

extension Comparable {
  fileprivate func clamped(to range: ClosedRange<Self>) -> Self { min(max(self, range.lowerBound), range.upperBound) }
}
