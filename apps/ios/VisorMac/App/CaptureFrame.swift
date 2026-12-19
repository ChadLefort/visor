#if DEBUG
  import AppKit
  import notify

  // oxlint-disable-next-line visor/comments -- notifyutil name and -captureFrame are used by the screenshot capture scripts
  /// `notifyutil -p com.visor.mac.capture-frame` sizes the main window to the `-captureFrame 1440x900` launch
  /// argument, so screenshots match the design boards when a tiling window manager has sized the window.
  enum CaptureFrame {
    private static let name = "com.visor.mac.capture-frame"

    static func listen() {
      var token: Int32 = 0

      notify_register_dispatch(name, &token, .main) { _ in
        MainActor.assumeIsolated { apply() }
      }
    }

    // oxlint-disable-next-line visor/comments -- -captureFrame is passed by the screenshot scripts and the bench
    /// The size `-captureFrame` names, which the bench also sizes its window to.
    static var size: CGSize? {
      let size = UserDefaults.standard.string(forKey: "captureFrame")?.split(separator: "x").compactMap { Double($0) }

      return size?.count == 2 ? size.map { CGSize(width: $0[0], height: $0[1]) } : nil
    }

    private static func apply() {
      guard let size, let window = NSApp.windows.first(where: { $0.isVisible && $0.frame.width >= 600 }) else { return }

      window.setFrame(NSRect(origin: CGPoint(x: 40, y: 40), size: size), display: true)
    }
  }
#endif
