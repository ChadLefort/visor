import AppKit
import SwiftUI
import VisorKit

struct VncCanvasView: NSViewRepresentable {
  let model: VmDesktopPaneModel

  func makeNSView(context: Context) -> VncCanvasNSView {
    let view = VncCanvasNSView()
    view.attach(to: model)
    return view
  }

  func updateNSView(_ view: VncCanvasNSView, context: Context) {
    view.attach(to: model)
  }

  static func dismantleNSView(_ view: VncCanvasNSView, coordinator: ()) {
    view.detach()
  }
}

final class VncCanvasNSView: NSView, TakesEveryKey {
  private weak var model: VmDesktopPaneModel?
  private var bitmapContext: CGContext?
  private var fbWidth = 0
  private var fbHeight = 0
  private var buttonMask: UInt8 = 0
  private var lastModifiers: NSEvent.ModifierFlags = []
  private var trackingArea: NSTrackingArea?

  override var acceptsFirstResponder: Bool { true }
  override var isOpaque: Bool { true }

  func attach(to next: VmDesktopPaneModel) {
    guard model !== next else { return }

    model?.onDamaged = nil
    model = next

    next.onDamaged = { [weak self] damaged, framebuffer in
      self?.applyUpdate(damaged: damaged, framebuffer: framebuffer)
    }

    if next.framebuffer.width > 0, next.framebuffer.height > 0 {
      let full = RfbRect(x: 0, y: 0, width: next.framebuffer.width, height: next.framebuffer.height)
      applyUpdate(damaged: [full], framebuffer: next.framebuffer)
    }

    watch()
  }

  override func viewDidMoveToWindow() {
    super.viewDidMoveToWindow()

    let center = NotificationCenter.default

    center.removeObserver(self, name: NSWindow.didChangeOcclusionStateNotification, object: nil)

    if let window {
      center.addObserver(
        self, selector: #selector(watch), name: NSWindow.didChangeOcclusionStateNotification, object: window)
    }

    watch()
  }

  @objc private func watch() { model?.watch(window?.occlusionState.contains(.visible) == true) }

  func detach() {
    model?.onDamaged = nil
    model = nil
  }

  override func updateTrackingAreas() {
    super.updateTrackingAreas()

    if let trackingArea { removeTrackingArea(trackingArea) }

    let area = NSTrackingArea(
      rect: bounds,
      options: [.mouseMoved, .activeInKeyWindow, .inVisibleRect],
      owner: self,
      userInfo: nil
    )
    addTrackingArea(area)
    trackingArea = area
  }

  private func applyUpdate(damaged: [RfbRect], framebuffer: VncFramebuffer) {
    guard framebuffer.width > 0, framebuffer.height > 0 else { return }

    let resized = framebuffer.width != fbWidth || framebuffer.height != fbHeight

    if resized || bitmapContext == nil {
      recreateContext(width: framebuffer.width, height: framebuffer.height)
      copyRect(
        RfbRect(x: 0, y: 0, width: framebuffer.width, height: framebuffer.height),
        from: framebuffer)
      needsDisplay = true
      return
    }

    for rect in damaged {
      copyRect(rect, from: framebuffer)
      setNeedsDisplay(viewRect(for: rect))
    }
  }

  private func recreateContext(width: Int, height: Int) {
    fbWidth = width
    fbHeight = height
    let bitmapInfo = CGBitmapInfo.byteOrder32Little.rawValue | CGImageAlphaInfo.noneSkipFirst.rawValue
    bitmapContext = CGContext(
      data: nil,
      width: width,
      height: height,
      bitsPerComponent: 8,
      bytesPerRow: width * VncFramebuffer.bytesPerPixel,
      space: CGColorSpaceCreateDeviceRGB(),
      bitmapInfo: bitmapInfo
    )
  }

  private func copyRect(_ rect: RfbRect, from framebuffer: VncFramebuffer) {
    guard let context = bitmapContext, let dstBase = context.data else { return }

    let bpp = VncFramebuffer.bytesPerPixel
    let copyWidth = min(rect.width, fbWidth - rect.x)
    let copyHeight = min(rect.height, fbHeight - rect.y)

    guard rect.x >= 0, rect.y >= 0, copyWidth > 0, copyHeight > 0 else { return }

    let rowBytes = copyWidth * bpp
    let srcStride = framebuffer.bytesPerRow
    let dstStride = context.bytesPerRow

    framebuffer.pixels.withUnsafeBytes { srcRaw in
      guard let srcBase = srcRaw.baseAddress else { return }

      for row in 0..<copyHeight {
        let srcOffset = (rect.y + row) * srcStride + rect.x * bpp
        let dstOffset = (rect.y + row) * dstStride + rect.x * bpp
        memcpy(dstBase.advanced(by: dstOffset), srcBase.advanced(by: srcOffset), rowBytes)
      }
    }
  }

  override func draw(_ dirtyRect: NSRect) {
    guard let cg = NSGraphicsContext.current?.cgContext else { return }

    cg.setFillColor(NSColor.black.cgColor)
    cg.fill(dirtyRect)

    guard fbWidth > 0, fbHeight > 0, let image = bitmapContext?.makeImage() else { return }

    let dest = displayRect()
    let visible = dirtyRect.intersection(dest)

    guard !visible.isNull, !visible.isEmpty, dest.width > 0, dest.height > 0 else { return }

    cg.saveGState()
    cg.clip(to: visible)
    cg.interpolationQuality = .high
    cg.draw(image, in: dest)
    cg.restoreGState()
  }

  private func displayRect() -> NSRect {
    guard fbWidth > 0, fbHeight > 0, bounds.width > 0, bounds.height > 0 else { return .zero }

    let scale = min(bounds.width / CGFloat(fbWidth), bounds.height / CGFloat(fbHeight))
    let width = CGFloat(fbWidth) * scale
    let height = CGFloat(fbHeight) * scale
    let x = (bounds.width - width) * 0.5
    let y = (bounds.height - height) * 0.5
    return NSRect(x: x, y: y, width: width, height: height)
  }

  private func viewRect(for rect: RfbRect) -> NSRect {
    let dest = displayRect()

    guard fbWidth > 0, fbHeight > 0, dest.width > 0, dest.height > 0 else { return bounds }

    let scaleX = dest.width / CGFloat(fbWidth)
    let scaleY = dest.height / CGFloat(fbHeight)
    let x = dest.minX + CGFloat(rect.x) * scaleX
    let y = dest.maxY - CGFloat(rect.y + rect.height) * scaleY
    let width = CGFloat(rect.width) * scaleX
    let height = CGFloat(rect.height) * scaleY
    return NSRect(x: x, y: y, width: width, height: height).insetBy(dx: -2, dy: -2)
  }

  private func framebufferPoint(for event: NSEvent) -> (x: Int, y: Int)? {
    guard fbWidth > 0, fbHeight > 0 else { return nil }

    let local = convert(event.locationInWindow, from: nil)
    let dest = displayRect()

    guard dest.width > 0, dest.height > 0 else { return nil }

    let normX = (local.x - dest.minX) / dest.width
    let normY = (dest.maxY - local.y) / dest.height
    let x = max(0, min(fbWidth - 1, Int((normX * CGFloat(fbWidth)).rounded())))
    let y = max(0, min(fbHeight - 1, Int((normY * CGFloat(fbHeight)).rounded())))
    return (x, y)
  }

  private func sendPointer(for event: NSEvent) {
    guard let point = framebufferPoint(for: event) else { return }

    model?.sendPointer(buttons: buttonMask, x: point.x, y: point.y)
  }

  override func mouseDown(with event: NSEvent) {
    window?.makeFirstResponder(self)
    model?.syncClipboardIfNeeded()
    buttonMask |= 0x01
    sendPointer(for: event)
  }

  override func mouseUp(with event: NSEvent) {
    buttonMask &= ~0x01
    sendPointer(for: event)
  }

  override func mouseDragged(with event: NSEvent) { sendPointer(for: event) }

  override func mouseMoved(with event: NSEvent) { sendPointer(for: event) }

  override func rightMouseDown(with event: NSEvent) {
    window?.makeFirstResponder(self)
    buttonMask |= 0x04
    sendPointer(for: event)
  }

  override func rightMouseUp(with event: NSEvent) {
    buttonMask &= ~0x04
    sendPointer(for: event)
  }

  override func rightMouseDragged(with event: NSEvent) { sendPointer(for: event) }

  override func otherMouseDown(with event: NSEvent) {
    window?.makeFirstResponder(self)
    buttonMask |= 0x02
    sendPointer(for: event)
  }

  override func otherMouseUp(with event: NSEvent) {
    buttonMask &= ~0x02
    sendPointer(for: event)
  }

  override func otherMouseDragged(with event: NSEvent) { sendPointer(for: event) }

  override func scrollWheel(with event: NSEvent) {
    guard let point = framebufferPoint(for: event) else { return }

    if event.scrollingDeltaY != 0 {
      let bit: UInt8 = event.scrollingDeltaY > 0 ? 0x08 : 0x10
      model?.sendPointer(buttons: buttonMask | bit, x: point.x, y: point.y)
      model?.sendPointer(buttons: buttonMask, x: point.x, y: point.y)
    }

    if event.scrollingDeltaX != 0 {
      let bit: UInt8 = event.scrollingDeltaX > 0 ? 0x20 : 0x40
      model?.sendPointer(buttons: buttonMask | bit, x: point.x, y: point.y)
      model?.sendPointer(buttons: buttonMask, x: point.x, y: point.y)
    }
  }

  override func keyDown(with event: NSEvent) {
    if event.modifierFlags.contains(.control) || event.modifierFlags.contains(.command) {
      model?.syncClipboardIfNeeded()
    }

    guard let keysym = MacKeysym.keysym(for: event) else { return }

    model?.sendKey(down: true, keysym: keysym)
  }

  override func keyUp(with event: NSEvent) {
    guard let keysym = MacKeysym.keysym(for: event) else { return }

    model?.sendKey(down: false, keysym: keysym)
  }

  override func flagsChanged(with event: NSEvent) {
    if let transition = MacKeysym.modifierTransition(for: event, previous: lastModifiers) {
      model?.sendKey(down: transition.down, keysym: transition.keysym)
    }

    lastModifiers = event.modifierFlags
  }
}
