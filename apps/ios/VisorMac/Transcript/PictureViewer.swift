import AppKit
import SwiftUI
import VisorKit

extension View {
  func pictureLightbox() -> some View {
    overlay { PictureLightboxHost() }
  }
}

struct FloatingPictureHost: ViewModifier {
  let floating: Bool

  func body(content: Content) -> some View {
    if floating {
      content
        .blursUnderModal()
        .pictureLightbox()
    } else {
      content
    }
  }
}

private struct PictureLightboxHost: View {
  @Environment(AppModel.self) private var app
  @Environment(Keyboard.self) private var keyboard
  @State private var hostWindow = PictureAnchorBox()

  var body: some View {
    let lightbox = PictureLightbox.shared
    let shown = lightbox.isHosted(in: hostWindow.view?.window)

    ZStack {
      if shown, let session = lightbox.session {
        PictureViewer(session: session)
      }
    }
    .background { HostWindowProbe(box: hostWindow) }
    .onChange(of: app.paletteOpen || keyboard.guideOpen || PaneMap.shared.open) { _, covered in
      if covered, lightbox.isOpen { lightbox.close() }
    }
    .onDisappear {
      if let window = hostWindow.view?.window, lightbox.window === window {
        lightbox.setWindowButtonsVisible(true, in: window)
      }
    }
  }
}

private struct HostWindowProbe: NSViewRepresentable {
  let box: PictureAnchorBox

  func makeNSView(context: Context) -> ProbeView { ProbeView() }

  func updateNSView(_ view: ProbeView, context: Context) { box.view = view }
}

private final class ProbeView: NSView {
  override func hitTest(_ point: NSPoint) -> NSView? { nil }
}

struct PictureViewer: View {
  private static let modalCornerRadius: CGFloat = 10
  private static let chromeIdleDelay: Duration = .seconds(2.2)

  let session: PictureLightbox.Session
  @Environment(\.accessibilityReduceMotion) private var still
  @State private var barSize = CGSize(width: 240, height: 36)
  @State private var chromeVisible = true
  @State private var hoveringChrome = false
  @State private var copied = false
  @State private var idleTask: Task<Void, Never>?
  @State private var copiedTask: Task<Void, Never>?

  var body: some View {
    let lightbox = PictureLightbox.shared
    let phase = lightbox.phase
    let current = session.currentItem.picture
    let displayImage = session.currentImage ?? previewImage(for: current)

    GeometryReader { proxy in
      let viewport = proxy.size
      let fitted = lightbox.fittedSize(for: session)
      let scaled = CGSize(width: fitted.width * session.zoom, height: fitted.height * session.zoom)
      let centerRect = CGRect(
        x: (viewport.width - scaled.width) / 2 + session.pan.width + session.swipeOffset,
        y: (viewport.height - scaled.height) / 2 + session.pan.height,
        width: scaled.width, height: scaled.height)
      let frameSpec = animatedFrame(center: centerRect, phase: phase)
      let barCenter = PictureFit.chromeCenter(
        imageRect: centerRect, viewport: viewport, barSize: barSize, fullScreen: session.fullScreen,
        zoomed: session.zoom > 1.01)

      ZStack(alignment: .topLeading) {
        backdrop(phase: phase)

        PictureZoomCanvas(
          spec: .init(
            image: displayImage, frame: frameSpec.frame, cornerRadius: frameSpec.radius,
            imageOpacity: frameSpec.opacity, showsBorder: !session.fullScreen && phase == .open && displayImage != nil,
            borderColor: NSColor(Palette.border).withAlphaComponent(0.65), zoom: session.zoom,
            canSwipeBack: session.selection > 0, canSwipeForward: session.selection < session.items.count - 1,
            phase: phase, animateRevision: lightbox.animateCameraRevision, reduceMotion: still),
          callbacks: .init(
            onBackdropClick: { lightbox.close() },
            onBackdropDoubleClick: { lightbox.toggleFullScreen() },
            onDoubleClick: { lightbox.toggleActualZoom(at: $0) },
            onPinch: { lightbox.pinch(scaleFactor: $0, at: $1) },
            onPan: { lightbox.pan(by: $0) },
            onSwipeOffset: { lightbox.setSwipeOffset($0) },
            onSwipeStep: { lightbox.step($0) },
            onPointerMove: { lightbox.wakeChrome() })
        )
        .frame(width: viewport.width, height: viewport.height)

        if displayImage == nil, phase == .open {
          statusOverlay(failed: session.failed.contains(current.id))
            .position(x: viewport.width / 2, y: viewport.height / 2)
        }

        PictureChromeBar(
          session: session, copied: copied,
          hovering: $hoveringChrome
        )
        .onGeometryChange(for: CGSize.self) {
          $0.size
        } action: {
          barSize = $0
        }
        .position(barCenter)
        .opacity(phase == .open && chromeVisible ? 1 : 0)
        .allowsHitTesting(phase == .open && chromeVisible)
        .animation(chromeVisible ? DeskMotion.fade : DeskMotion.easeOut(0.35), value: chromeVisible)
        .animation(DeskMotion.fade, value: phase)
        .animation(still ? nil : DeskMotion.panel, value: session.fullScreen)
      }
      .frame(width: viewport.width, height: viewport.height)
      .onAppear {
        lightbox.updateViewport(viewport)
        scheduleChromeFade()
      }
      .onChange(of: viewport) { _, next in lightbox.updateViewport(next) }
    }
    .ignoresSafeArea()
    .task(id: "\(session.id):\(session.selection)") { await loadCurrentAndNeighbors() }
    .onChange(of: lightbox.chromeWakeRevision) { wakeChrome() }
    .onChange(of: hoveringChrome) { _, hovered in
      if hovered {
        idleTask?.cancel()
        chromeVisible = true
      } else {
        scheduleChromeFade()
      }
    }
    .onChange(of: lightbox.copiedRevision) { flashCopied() }
    .onDisappear {
      idleTask?.cancel()
      copiedTask?.cancel()
    }
    .accessibilityElement(children: .contain)
    .accessibilityLabel("Picture viewer")
    .accessibilityAddTraits(.isModal)
  }

  @ViewBuilder
  private func backdrop(phase: PictureLightbox.Phase) -> some View {
    let active = phase == .open

    ZStack {
      ModalScrim(label: "Close picture") { PictureLightbox.shared.close() }
        .opacity(active && !session.fullScreen ? 1 : 0)

      Color.black
        .ignoresSafeArea()
        .opacity(active && session.fullScreen ? 1 : 0)
        .allowsHitTesting(false)
    }
    .animation(DeskMotion.fade, value: active)
    .animation(still ? DeskMotion.fade : DeskMotion.panel, value: session.fullScreen)
  }

  private func statusOverlay(failed: Bool) -> some View {
    Group {
      if failed {
        Label("Picture unavailable", systemImage: "photo.badge.exclamationmark")
          .font(.system(size: 13.5, weight: .medium))
          .foregroundStyle(.white.opacity(0.85))
          .padding(.horizontal, Space.md)
          .padding(.vertical, Space.sm)
          .background(.black.opacity(0.75), in: .capsule)
      } else {
        LoadingRing(size: .regular)
      }
    }
  }

  private func previewImage(for picture: Picture) -> NSImage? {
    if let preview = session.openingPreview, session.openingPictureID == picture.id {
      return preview
    }

    return MediaStore.shared.preview(picture, session.client)
  }

  private func animatedFrame(
    center: CGRect, phase: PictureLightbox.Phase
  ) -> (
    frame: CGRect, radius: CGFloat, opacity: CGFloat
  ) {
    let restingRadius: CGFloat = session.fullScreen ? 0 : Self.modalCornerRadius

    switch phase {
    case .opening:
      if !still, let source = session.sourceRect {
        return (source, session.sourceCornerRadius, 1)
      }

      return (center, restingRadius, 0)
    case .open:
      return (center, restingRadius, 1)
    case .closing:
      if !still, let target = session.targetRect {
        return (target, session.targetCornerRadius, 1)
      }

      if still { return (center, restingRadius, 0) }

      let shrunk = CGRect(
        x: center.midX - center.width * 0.47, y: center.midY - center.height * 0.47,
        width: center.width * 0.94, height: center.height * 0.94)

      return (shrunk, restingRadius, 0)
    }
  }

  private func loadCurrentAndNeighbors() async {
    let lightbox = PictureLightbox.shared
    let picture = session.currentItem.picture

    if session.loaded[picture.id] == nil {
      do {
        let image = try await MediaStore.shared.load(picture, session.client, box: nil)

        if !Task.isCancelled { lightbox.recordLoaded(image, for: picture) }
      } catch {
        if !Task.isCancelled { lightbox.recordFailed(for: picture) }
      }
    }

    let neighbors = [session.selection - 1, session.selection + 1].filter { session.items.indices.contains($0) }

    for index in neighbors {
      guard !Task.isCancelled else { return }

      let neighbor = session.items[index].picture

      if session.loaded[neighbor.id] == nil,
        let image = try? await MediaStore.shared.load(neighbor, session.client, box: nil),
        !Task.isCancelled
      {
        lightbox.recordLoaded(image, for: neighbor)
      }
    }
  }

  private func wakeChrome() {
    if !chromeVisible { chromeVisible = true }

    scheduleChromeFade()
  }

  private func scheduleChromeFade() {
    idleTask?.cancel()

    guard !hoveringChrome, !NSWorkspace.shared.isVoiceOverEnabled else { return }

    idleTask = Task { @MainActor in
      try? await Task.sleep(for: Self.chromeIdleDelay)

      guard !Task.isCancelled, !hoveringChrome, !NSWorkspace.shared.isVoiceOverEnabled else { return }

      chromeVisible = false
    }
  }

  private func flashCopied() {
    copiedTask?.cancel()
    copied = true
    copiedTask = Task { @MainActor in
      try? await Task.sleep(for: .seconds(1.2))

      if !Task.isCancelled { copied = false }
    }
  }
}

private struct PictureChromeBar: View {
  let session: PictureLightbox.Session
  let copied: Bool
  @Binding var hovering: Bool
  @State private var shareBox = PictureAnchorBox()
  @Environment(\.accessibilityReduceTransparency) private var plain

  var body: some View {
    let lightbox = PictureLightbox.shared
    let ready = session.currentImage != nil
    let multiple = session.items.count > 1
    let zoomed = session.zoom > 1.01
    let level = WindowLook.shared.glass.drawn(plain: plain)

    HStack(spacing: 2) {
      barButton("Close", symbol: "xmark", keys: PictureKeys.close) { lightbox.close() }

      if multiple {
        barDivider

        barButton(
          "Previous picture", symbol: "chevron.left", keys: PictureKeys.previous, disabled: session.selection == 0
        ) {
          lightbox.step(-1)
        }

        Text("\(session.selection + 1) / \(session.items.count)")
          .font(.mono(12, weight: .medium))
          .monospacedDigit()
          .foregroundStyle(.white.opacity(0.88))
          .padding(.horizontal, 6)
          .accessibilityLabel("Picture \(session.selection + 1) of \(session.items.count)")

        barButton(
          "Next picture", symbol: "chevron.right", keys: PictureKeys.next,
          disabled: session.selection == session.items.count - 1
        ) {
          lightbox.step(1)
        }
      }

      if zoomed {
        barDivider

        Button {
          lightbox.resetZoom()
        } label: {
          Text("\(Int((session.zoom * 100).rounded()))%")
            .font(.mono(11.5, weight: .medium))
            .monospacedDigit()
            .foregroundStyle(.white.opacity(0.9))
            .padding(.horizontal, 8)
            .frame(height: 28)
            .contentShape(.capsule)
        }
        .buttonStyle(ChromePillButtonStyle())
        .help("Fit to window (⌘0)")
        .accessibilityLabel("Zoom \(Int((session.zoom * 100).rounded())) percent, reset to fit")
      }

      barDivider

      barButton(
        copied ? "Copied" : "Copy", symbol: copied ? "checkmark" : "doc.on.doc",
        tint: copied ? Palette.teal : .white.opacity(0.92),
        keys: PictureKeys.copy, disabled: !ready
      ) {
        lightbox.copyCurrent()
      }

      barButton("Share", symbol: "square.and.arrow.up", disabled: !ready) {
        if let anchor = shareBox.view { lightbox.shareCurrent(from: anchor) }
      }
      .background { HostWindowProbe(box: shareBox) }

      barButton("Open in Preview", symbol: "arrow.up.forward.app", disabled: !ready) {
        lightbox.openCurrentInPreview()
      }

      barButton(
        session.fullScreen ? "Exit full screen" : "Full screen",
        symbol: session.fullScreen ? "arrow.down.right.and.arrow.up.left" : "arrow.up.left.and.arrow.down.right",
        keys: PictureKeys.fullScreen
      ) {
        lightbox.toggleFullScreen()
      }
    }
    .padding(.horizontal, 6)
    .frame(height: 36)
    .background(.black.opacity(level == .solid ? 0.92 : 0.72), in: .capsule)
    .glassEffect(
      level == .clear
        ? .clear.tint(.black.opacity(0.45)) : level == .solid ? .identity : .regular.tint(.black.opacity(0.6)),
      in: .capsule
    )
    .overlay { Capsule().strokeBorder(.white.opacity(0.16), lineWidth: 1).allowsHitTesting(false) }
    .fixedSize()
    .onHover { hovering = $0 }
  }

  private var barDivider: some View {
    Rectangle()
      .fill(.white.opacity(0.16))
      .frame(width: 1, height: 14)
      .padding(.horizontal, 4)
      .accessibilityHidden(true)
  }

  private func barButton(
    _ label: String, symbol: String, tint: Color = .white.opacity(0.92), keys: KeyChord? = nil, disabled: Bool = false,
    action: @escaping () -> Void
  ) -> some View {
    Button(action: action) {
      Image(systemName: symbol)
        .font(.system(size: 13, weight: .medium))
        .foregroundStyle(tint)
        .frame(width: 28, height: 28)
        .contentShape(.circle)
    }
    .buttonStyle(ChromeIconButtonStyle())
    .disabled(disabled)
    .opacity(disabled ? 0.35 : 1)
    .hint(label, keys: keys?.macLabel)
  }
}

private struct ChromeIconButtonStyle: ButtonStyle {
  @State private var hovered = false

  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .background(
        .white.opacity(configuration.isPressed ? 0.2 : hovered ? 0.14 : 0),
        in: .circle
      )
      .animation(DeskMotion.hover, value: hovered)
      .onHover { hovered = $0 }
      .vimKeyboardRing(in: Circle())
  }
}

private struct ChromePillButtonStyle: ButtonStyle {
  @State private var hovered = false

  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .background(
        .white.opacity(configuration.isPressed ? 0.2 : hovered ? 0.14 : 0),
        in: .capsule
      )
      .animation(DeskMotion.hover, value: hovered)
      .onHover { hovered = $0 }
      .vimKeyboardRing(in: Capsule())
  }
}
