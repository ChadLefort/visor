import AppKit
import Observation
import SwiftUI
import VisorKit

@Observable
@MainActor
final class PictureLightbox {
  static let shared = PictureLightbox()

  enum Phase: Equatable {
    case opening
    case open
    case closing
  }

  struct Session {
    let id = UUID()
    let items: [PictureGalleryItem]
    let client: VisorClient?
    weak var window: NSWindow?
    var selection: Int
    var fullScreen = false
    var zoom: CGFloat = 1
    var pan = CGSize.zero
    var swipeOffset: CGFloat = 0
    var sourceRect: CGRect?
    var sourceCornerRadius: CGFloat = 14
    var targetRect: CGRect?
    var targetCornerRadius: CGFloat = 14
    var openingPictureID: String?
    var openingPreview: NSImage?
    var loaded: [String: NSImage] = [:]
    var pixels: [String: CGSize] = [:]
    var failed: Set<String> = []

    var currentItem: PictureGalleryItem { items[selection] }
    var currentImage: NSImage? { loaded[currentItem.picture.id] }

    mutating func keep(_ image: NSImage, for picture: Picture) {
      loaded[picture.id] = image
      pixels[picture.id] = PictureLightbox.pixels(of: image)
    }
  }

  private(set) var session: Session?
  private(set) var phase: Phase = .open
  private(set) var chromeWakeRevision = 0
  private(set) var copiedRevision = 0
  private(set) var animateCameraRevision = 0
  private(set) var viewport = CGSize.zero

  @ObservationIgnored private var closeTask: Task<Void, Never>?
  @ObservationIgnored private var openTask: Task<Void, Never>?

  private init() {}

  var isOpen: Bool { session != nil }
  var isFullScreen: Bool { session?.fullScreen == true }
  var window: NSWindow? { session?.window }

  func isHosted(in window: NSWindow?) -> Bool {
    guard let session else { return false }

    if let target = session.window { return target === window }

    return window == nil || window === PaneWindows.main
  }

  func updateViewport(_ size: CGSize) {
    guard size.width > 0, size.height > 0 else { return }

    viewport = size

    if var current = session, current.zoom > 1 {
      let fitted = fittedSize(for: current)

      current.pan = PictureFit.clampedPan(current.pan, fitted: fitted, zoom: current.zoom, viewport: size)
      session = current
    }
  }

  func open(
    pictures: [Picture], selection: Int, conversation: ConversationModel?, messageID: String?, client: VisorClient?,
    sourceView: NSView?, cornerRadius: CGFloat
  ) {
    guard pictures.indices.contains(selection) else { return }

    closeTask?.cancel()
    closeTask = nil
    openTask?.cancel()
    openTask = nil

    let clicked = pictures[selection]
    let resolved = resolveGallery(
      fallback: pictures, fallbackIndex: selection, clicked: clicked, conversation: conversation, messageID: messageID)
    let fallbackWindow = sourceView?.window ?? NSApp.keyWindow ?? PaneWindows.main
    let snapshot =
      sourceView.flatMap { PictureThumbnails.shared.snapshot(of: $0, cornerRadius: cornerRadius) }
      ?? PictureThumbnails.shared.snapshot(for: resolved.items[resolved.selection], in: fallbackWindow)
    let preview =
      MediaStore.shared.cached(clicked, client, box: nil)
      ?? MediaStore.shared.preview(clicked, client)

    var next = Session(
      items: resolved.items, client: client, window: snapshot?.window ?? fallbackWindow, selection: resolved.selection)

    next.sourceRect = snapshot?.rect
    next.sourceCornerRadius = snapshot?.cornerRadius ?? cornerRadius
    next.openingPictureID = clicked.id
    next.openingPreview = preview

    if let full = MediaStore.shared.cached(clicked, client, box: nil) { next.keep(full, for: clicked) }

    session = next
    phase = .opening
    chromeWakeRevision += 1

    openTask = Task { @MainActor [weak self] in
      await Task.yield()

      guard let self, !Task.isCancelled, self.session?.id == next.id, self.phase == .opening else { return }

      self.phase = .open
    }
  }

  func close() {
    guard var current = session, phase != .closing else { return }

    openTask?.cancel()
    openTask = nil
    closeTask?.cancel()

    let target = PictureThumbnails.shared.snapshot(for: current.currentItem, in: current.window)

    setWindowButtonsVisible(true, in: current.window)
    current.fullScreen = false
    current.zoom = 1
    current.pan = .zero
    current.swipeOffset = 0
    current.targetRect = target?.rect
    current.targetCornerRadius = target?.cornerRadius ?? current.sourceCornerRadius
    session = current
    phase = .closing

    let closingID = current.id
    let delay = DeskMotion.still ? DeskMotion.fast : DeskMotion.base

    closeTask = Task { @MainActor [weak self] in
      try? await Task.sleep(for: .seconds(delay))

      guard let self, !Task.isCancelled, self.session?.id == closingID else { return }

      self.session = nil
      self.phase = .open
    }
  }

  func recordLoaded(_ image: NSImage, for picture: Picture) {
    guard var current = session else { return }

    current.keep(image, for: picture)
    current.failed.remove(picture.id)
    session = current
  }

  func recordFailed(for picture: Picture) {
    guard var current = session else { return }

    current.failed.insert(picture.id)
    session = current
  }

  func toggleFullScreen() {
    guard var current = session, phase == .open else { return }

    current.fullScreen.toggle()
    current.zoom = 1
    current.pan = .zero
    current.swipeOffset = 0
    session = current
    animateCameraRevision += 1
    chromeWakeRevision += 1
    setWindowButtonsVisible(!current.fullScreen, in: current.window)
  }

  func step(_ delta: Int) {
    guard var current = session, phase == .open, current.items.count > 1 else { return }

    let nextIndex = min(max(current.selection + delta, 0), current.items.count - 1)

    guard nextIndex != current.selection else { return }

    current.selection = nextIndex
    current.zoom = 1
    current.pan = .zero
    current.swipeOffset = 0

    let nextPicture = current.items[nextIndex].picture

    if let full = MediaStore.shared.cached(nextPicture, current.client, box: nil) {
      current.keep(full, for: nextPicture)
    }

    session = current
    chromeWakeRevision += 1
    Haptics.alignment()
  }

  func setSwipeOffset(_ offset: CGFloat) {
    guard var current = session, phase == .open else { return }

    current.swipeOffset = offset
    session = current
  }

  func zoomIn() {
    guard let current = session, phase == .open else { return }

    let actual = actualZoom(for: current)
    let next = PictureFit.clampedZoom(current.zoom * PictureFit.zoomStep, actual: actual)

    applyZoom(next, pan: current.pan, animated: true)
  }

  func zoomOut() {
    guard let current = session, phase == .open else { return }

    let actual = actualZoom(for: current)
    let next = PictureFit.clampedZoom(current.zoom / PictureFit.zoomStep, actual: actual)

    applyZoom(next, pan: current.pan, animated: true)
  }

  func resetZoom() {
    guard session != nil, phase == .open else { return }

    applyZoom(1, pan: .zero, animated: true)
  }

  func toggleActualZoom(at anchor: CGPoint) {
    guard let current = session, phase == .open else { return }

    if current.zoom > 1.01 {
      applyZoom(1, pan: .zero, animated: true)
    } else {
      let target = actualZoom(for: current)
      let fitted = fittedSize(for: current)
      let nextPan = PictureFit.anchoredPan(
        currentPan: current.pan, currentZoom: current.zoom, nextZoom: target, anchor: anchor, viewport: viewport,
        fitted: fitted)

      applyZoom(target, pan: nextPan, animated: true)
    }
  }

  func pinch(scaleFactor: CGFloat, at anchor: CGPoint) {
    guard let current = session, phase == .open else { return }

    let actual = actualZoom(for: current)
    let next = PictureFit.clampedZoom(current.zoom * scaleFactor, actual: actual)
    let crossedToFit = current.zoom > 1.01 && next == 1
    let fitted = fittedSize(for: current)
    let nextPan =
      next == 1
      ? .zero
      : PictureFit.anchoredPan(
        currentPan: current.pan, currentZoom: current.zoom, nextZoom: next, anchor: anchor, viewport: viewport,
        fitted: fitted)

    applyZoom(next, pan: nextPan, animated: false)

    if crossedToFit { Haptics.alignment() }
  }

  func pan(by delta: CGSize) {
    guard var current = session, phase == .open, current.zoom > 1.01 else { return }

    let fitted = fittedSize(for: current)
    let proposed = CGSize(width: current.pan.width + delta.width, height: current.pan.height + delta.height)

    current.pan = PictureFit.clampedPan(proposed, fitted: fitted, zoom: current.zoom, viewport: viewport)
    session = current
  }

  func wakeChrome() {
    chromeWakeRevision += 1
  }

  func copyCurrent() {
    guard let image = session?.currentImage else { return }

    let pasteboard = NSPasteboard.general

    pasteboard.clearContents()
    pasteboard.writeObjects([image])
    copiedRevision += 1
    chromeWakeRevision += 1
  }

  func openCurrentInPreview() {
    guard let current = session, let image = current.currentImage else { return }

    let picture = current.currentItem.picture

    Task {
      guard let url = await PictureFileExport.shared.fileURL(for: picture, image: image) else { return }

      if let preview = NSWorkspace.shared.urlForApplication(withBundleIdentifier: "com.apple.Preview") {
        _ = try? await NSWorkspace.shared.open([url], withApplicationAt: preview, configuration: .init())
      } else {
        NSWorkspace.shared.open(url)
      }
    }
  }

  func shareCurrent(from anchorView: NSView) {
    guard let current = session, let image = current.currentImage else { return }

    let picture = current.currentItem.picture

    Task {
      let url = await PictureFileExport.shared.fileURL(for: picture, image: image)
      let items: [Any] = url.map { [$0] } ?? [image]
      let picker = NSSharingServicePicker(items: items)

      picker.show(relativeTo: anchorView.bounds, of: anchorView, preferredEdge: .minY)
    }
  }

  func handleKey(_ event: NSEvent) -> Bool {
    guard let current = session else { return false }

    if let target = current.window, let eventWindow = event.window, eventWindow !== target { return false }

    guard let chord = KeyChord(event) else { return false }

    if chord.mod { return handleCommandKey(chord) }

    if chord.ctrl || chord.alt { return true }

    return handlePlainKey(chord, in: current)
  }

  func backingScale(for current: Session) -> CGFloat {
    current.window?.backingScaleFactor ?? NSScreen.main?.backingScaleFactor ?? 2
  }

  func pixelSize(for current: Session) -> CGSize {
    if let known = current.pixels[current.currentItem.picture.id] { return known }

    if let known = current.currentItem.picture.pixelSize
      ?? MediaStore.shared.size(current.currentItem.picture, current.client)
    {
      return known
    }

    if let preview = current.openingPreview ?? MediaStore.shared.preview(current.currentItem.picture, current.client) {
      return Self.pixels(of: preview)
    }

    return CGSize(width: 800, height: 600)
  }

  func fittedSize(for current: Session) -> CGSize {
    let room =
      viewport == .zero ? (current.window?.contentView?.bounds.size ?? CGSize(width: 1440, height: 900)) : viewport

    return PictureFit.fittedSize(pixels: pixelSize(for: current), viewport: room, fullScreen: current.fullScreen)
  }

  func actualZoom(for current: Session) -> CGFloat {
    PictureFit.actualZoom(
      pixels: pixelSize(for: current), fitted: fittedSize(for: current), backingScale: backingScale(for: current))
  }

  static func pixels(of image: NSImage) -> CGSize {
    if let cg = image.cgImage(forProposedRect: nil, context: nil, hints: nil), cg.width > 0, cg.height > 0 {
      return CGSize(width: cg.width, height: cg.height)
    }

    if let rep = image.representations.first, rep.pixelsWide > 0, rep.pixelsHigh > 0 {
      return CGSize(width: rep.pixelsWide, height: rep.pixelsHigh)
    }

    return image.size
  }

  func setWindowButtonsVisible(_ visible: Bool, in window: NSWindow?) {
    guard let window else { return }

    let buttons = [NSWindow.ButtonType.closeButton, .miniaturizeButton, .zoomButton].compactMap {
      window.standardWindowButton($0)
    }

    for button in buttons {
      button.alphaValue = visible ? 1 : 0
      button.isEnabled = visible
    }
  }

  private func applyZoom(_ zoom: CGFloat, pan: CGSize, animated: Bool) {
    guard var current = session else { return }

    let fitted = fittedSize(for: current)

    current.zoom = zoom
    current.pan = zoom <= 1.01 ? .zero : PictureFit.clampedPan(pan, fitted: fitted, zoom: zoom, viewport: viewport)
    session = current

    if animated { animateCameraRevision += 1 }

    chromeWakeRevision += 1
  }

  private func handleCommandKey(_ chord: KeyChord) -> Bool {
    guard !chord.ctrl, !chord.alt else { return false }

    switch chord.key {
    case "=", "+":
      zoomIn()
      return true
    case "-", "_":
      zoomOut()
      return true
    case "0":
      resetZoom()
      return true
    case PictureKeys.copy.key:
      copyCurrent()
      return true
    case "w":
      close()
      return true
    default: return false
    }
  }

  private func handlePlainKey(_ chord: KeyChord, in current: Session) -> Bool {
    switch chord.key {
    case PictureKeys.close.key:
      if current.fullScreen { toggleFullScreen() } else { close() }

      return true
    case " ":
      close()
      return true
    case PictureKeys.fullScreen.key, PictureKeys.fullScreen.key.lowercased():
      toggleFullScreen()
      return true
    case PictureKeys.previous.key:
      step(-1)
      return true
    case PictureKeys.next.key:
      step(1)
      return true
    case "h" where Keyboard.shared.preferences.vim:
      step(-1)
      return true
    case "l" where Keyboard.shared.preferences.vim:
      step(1)
      return true
    case "Tab", "Enter":
      chromeWakeRevision += 1
      return false
    default:
      return true
    }
  }

  private func resolveGallery(
    fallback: [Picture], fallbackIndex: Int, clicked: Picture, conversation: ConversationModel?, messageID: String?
  ) -> (items: [PictureGalleryItem], selection: Int) {
    if let conversation, !conversation.items.isEmpty {
      let collected = ConversationPicture.collect(from: conversation.items).map(PictureGalleryItem.init)

      if let exact = collected.firstIndex(where: { $0.messageID == messageID && $0.picture == clicked }) {
        return (collected, exact)
      }

      if let matched = collected.firstIndex(where: { $0.picture == clicked }) {
        return (collected, matched)
      }
    }

    let items = fallback.enumerated().map { index, picture in
      PictureGalleryItem(id: "local:\(index):\(picture.id)", picture: picture, messageID: messageID)
    }

    return (items, fallbackIndex)
  }
}

enum PictureKeys {
  static let close = KeyChord.plain("Escape")
  static let previous = KeyChord.plain("ArrowLeft")
  static let next = KeyChord.plain("ArrowRight")
  static let copy = KeyChord(mod: true, key: "c")
  static let fullScreen = KeyChord.plain("F")
}
