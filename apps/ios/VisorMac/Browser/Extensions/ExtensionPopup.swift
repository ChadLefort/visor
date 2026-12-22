import AppKit

final class ExtensionPopup: NSObject, NSPopoverDelegate {
  // oxlint-disable-next-line visor/comments -- the sizes Chrome allows a popup
  private static let smallest = NSSize(width: 25, height: 25)
  private static let largest = NSSize(width: 800, height: 600)
  private static var shown: ExtensionPopup?
  private static var closing: (address: String, click: Int)?

  private let address: String
  private let page: ExtensionPage
  private let popover = NSPopover()
  private var escape: Any?

  // oxlint-disable-next-line visor/comments -- a popover closes on a click outside it, before the button under that click hears it
  /// The same click that closed a popup doesn't open it again.
  static func show(_ address: String, running script: String, from anchor: NSView) async throws {
    if let closing, closing.address == address, NSApp.currentEvent?.type == .leftMouseUp,
      closing.click == NSApp.currentEvent?.eventNumber
    {
      return
    }

    shown?.popover.close()

    let page = try await ExtensionPage.open(address, running: script)

    guard anchor.window != nil else { return page.close() }

    let popup = ExtensionPopup(address, page)

    shown = popup
    popup.show(from: anchor)
  }

  private init(_ address: String, _ page: ExtensionPage) {
    self.address = address
    self.page = page
    super.init()
  }

  private func show(from anchor: NSView) {
    let controller = NSViewController()

    controller.view = page.view
    // oxlint-disable-next-line visor/comments -- a popover's own appearance is vibrant, which washes out the page's colours
    page.view.appearance = anchor.effectiveAppearance.bestMatch(from: [.aqua, .darkAqua])
      .flatMap(NSAppearance.init(named:))
    popover.contentViewController = controller
    popover.contentSize = NSSize(width: 200, height: 100)
    popover.behavior = .transient
    popover.animates = false
    popover.delegate = self
    page.onClose { [weak self] in self?.popover.close() }
    popover.show(relativeTo: anchor.bounds, of: anchor, preferredEdge: .maxY)
    page.fit(between: Self.smallest, and: Self.largest) { [weak self] in self?.popover.contentSize = $0 }
    page.view.window?.makeFirstResponder(page.view.subviews.first)
    escape = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { [weak self] event in
      let closes = MainActor.assumeIsolated {
        guard let self, event.keyCode == 53, event.window === self.page.view.window else { return false }

        self.popover.close()

        return true
      }

      return closes ? nil : event
    }
  }

  func popoverWillClose(_ notification: Notification) {
    if let event = NSApp.currentEvent, event.type == .leftMouseDown || event.type == .leftMouseUp {
      Self.closing = (address, event.eventNumber)
    } else {
      Self.closing = nil
    }
  }

  func popoverDidClose(_ notification: Notification) {
    if let escape { NSEvent.removeMonitor(escape) }

    page.close()

    if Self.shown === self { Self.shown = nil }
  }
}
