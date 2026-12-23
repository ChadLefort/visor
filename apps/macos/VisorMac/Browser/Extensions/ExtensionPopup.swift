import AppKit
import SwiftUI

final class ExtensionPopup: NSPanel, NSWindowDelegate {
  // oxlint-disable-next-line visor/comments -- the sizes Chrome allows a popup
  private static let smallest = NSSize(width: 25, height: 25)
  private static let largest = NSSize(width: 800, height: 600)
  private static var shown: ExtensionPopup?
  private static var closing: (address: String, click: Int)?

  private let address: String
  private let page: ExtensionPage
  private let button: NSRect
  private let cover = NSView()

  // oxlint-disable-next-line visor/comments -- a click outside a window takes its keys before the button under that click hears it
  /// The same click that closed a popup doesn't open it again.
  static func show(_ address: String, running script: String, from anchor: NSView) async throws {
    if let closing, closing.address == address, NSApp.currentEvent?.type == .leftMouseUp,
      closing.click == NSApp.currentEvent?.eventNumber
    {
      return
    }

    let isOpen = shown?.address == address

    shown?.close()

    if isOpen { return }

    let page = try await ExtensionPage.open(address, running: script)

    guard let window = anchor.window else { return page.close() }

    shown?.close()

    let popup = ExtensionPopup(address, page, under: window.convertToScreen(anchor.convert(anchor.bounds, to: nil)))

    shown = popup
    window.addChildWindow(popup, ordered: .above)
    popup.makeKeyAndOrderFront(nil)
    popup.start()
  }

  private init(_ address: String, _ page: ExtensionPage, under button: NSRect) {
    self.address = address
    self.page = page
    self.button = button
    super.init(contentRect: .zero, styleMask: .borderless, backing: .buffered, defer: false)
    isReleasedWhenClosed = false
    hasShadow = true
    animationBehavior = .none
    contentView = page.view
    cover.frame = page.view.bounds
    cover.autoresizingMask = [.width, .height]
    cover.wantsLayer = true
    cover.layer?.backgroundColor = NSColor(Palette.bg).cgColor
    page.view.addSubview(cover)
    delegate = self
    fit(NSSize(width: 200, height: 100))
  }

  private func start() {
    page.onClose { [weak self] in self?.close() }
    page.fit(between: Self.smallest, and: Self.largest) { [weak self] in self?.fit($0) }
    makeFirstResponder(page.view.subviews.first)

    // oxlint-disable-next-line visor/comments -- Chromium shows white until a page has painted, and draws it only while its window shows
    Task {
      await page.drawn()
      cover.removeFromSuperview()
    }
  }

  private func fit(_ size: NSSize) {
    let room = (NSScreen.screens.first { $0.frame.intersects(button) } ?? NSScreen.main)?.visibleFrame ?? button
    let below = button.minY - size.height
    let place = NSPoint(
      x: max(room.minX, min(button.maxX - size.width, room.maxX - size.width)),
      y: max(room.minY, min(below, room.maxY - size.height)))

    setFrame(NSRect(origin: place, size: size), display: true)
  }

  override var canBecomeKey: Bool { true }

  override func sendEvent(_ event: NSEvent) {
    if event.type == .keyDown, event.keyCode == 53 { close() } else { super.sendEvent(event) }
  }

  func windowDidResignKey(_ notification: Notification) { close() }

  override func close() {
    guard Self.shown === self else { return }

    Self.shown = nil

    if let event = NSApp.currentEvent, event.type == .leftMouseDown || event.type == .leftMouseUp {
      Self.closing = (address, event.eventNumber)
    } else {
      Self.closing = nil
    }

    let owner = parent
    let hadKeys = isKeyWindow

    owner?.removeChildWindow(self)
    super.close()
    page.close()

    if hadKeys { owner?.makeKey() }
  }
}
