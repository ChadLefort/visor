import AppKit
import CoreMedia
import SwiftUI
import VideoToolbox
import VisorKit

struct DeviceScreen: View {
  let device: Device
  let client: VisorClient
  let report: (String?) -> Void
  let resized: (CGSize) -> Void
  @State private var stream = DeviceStream()
  @State private var attempt = 0
  @State private var sender: DeviceInputSender?

  var body: some View {
    ZStack {
      if let seed = stream.seed {
        Image(decorative: seed, scale: 1).resizable().aspectRatio(contentMode: .fit)
      }

      DeviceSurface(layer: stream.layer) { sender?.send($0) }
        .accessibilityLabel("\(device.name) screen")

      overlay
    }
    .task(id: attempt) { await stream.run(client, device, resized: resized) }
    .onAppear {
      sender = DeviceInputSender(id: device.id, client: client) { [device, report] failed in
        report(failed.map { "Couldn't send that to \(device.name). \($0)" })
      }
    }
  }

  @ViewBuilder
  private var overlay: some View {
    switch stream.status {
    case .streaming:
      EmptyView()
    case .failed(let detail):
      DeviceMessage(symbol: "exclamationmark.circle", title: "Can't show the screen", detail: detail, danger: true) {
        Button("Try again") { attempt += 1 }
      }
      .background(Palette.bg.opacity(0.92))
    case .connecting, .waiting:
      DeviceMessage(title: waiting, working: true)
        .background(Palette.bg.opacity(stream.painted || stream.seed != nil ? 0.6 : 1))
    }
  }

  private var waiting: String {
    if stream.painted { return "Reconnecting…" }

    return stream.status == .waiting ? "Waiting for the screen…" : "Connecting to \(device.name)…"
  }
}

@MainActor
@Observable
final class DeviceStream {
  enum Status: Equatable {
    case connecting, waiting, streaming
    case failed(String)
  }

  private enum Outcome {
    case refused(String)
    case dropped, empty
  }

  private(set) var status = Status.connecting
  private(set) var painted = false
  private(set) var seed: CGImage?
  @ObservationIgnored let layer = CALayer()
  @ObservationIgnored private var decoder: VTDecompressionSession?
  @ObservationIgnored private var reading: Task<Outcome, Never>?

  init() {
    layer.contentsGravity = .resizeAspect
    // oxlint-disable-next-line visor/comments -- Core Animation implicit contents animation
    // A layer fades between contents unless its contents action is disabled.
    layer.actions = ["contents": NSNull()]
  }

  func run(_ client: VisorClient, _ device: Device, resized: @escaping (CGSize) -> Void) async {
    status = .connecting

    while !Task.isCancelled {
      let reader = Task { await read(client, device, resized: resized) }

      reading = reader

      let outcome = await withTaskCancellationHandler {
        await reader.value
      } onCancel: {
        reader.cancel()
      }

      guard !Task.isCancelled else { return }

      switch outcome {
      case .refused(let detail):
        status = .failed(detail)

        return
      case .empty:
        status = .failed("The device hub sent no picture.")

        return
      case .dropped:
        status = .connecting

        do { try await Task.sleep(for: .seconds(1)) } catch { return }
      }
    }
  }

  private func read(_ client: VisorClient, _ device: Device, resized: (CGSize) -> Void) async -> Outcome {
    var video = DeviceVideo(platform: device.platform)
    var played = false
    var watchdog: Task<Void, any Error>?

    defer { watchdog?.cancel() }

    do {
      for try await record in client.deviceVideo(device.id) {
        guard let record else {
          status = .waiting
          // oxlint-disable-next-line visor/comments -- iOS Simulator stream behaviour
          // An idle simulator may never send another keyframe, so a stream with no picture soon starts over.
          watchdog = Task {
            try await Task.sleep(for: .seconds(15))

            if status != .streaming { reading?.cancel() }
          }

          continue
        }

        for output in video.read(record) {
          switch output {
          case .size(let size): resized(size)
          case .seed(let image): if !painted { seed = image }
          case .frame(let sample):
            guard show(sample) else { continue }

            played = true

            if status != .streaming {
              status = .streaming
              painted = true
              seed = nil
            }
          }
        }
      }
    } catch let error as VisorError where !played {
      return .refused(error.message)
    } catch {
    }

    return played ? .dropped : .empty
  }

  private func show(_ sample: CMSampleBuffer) -> Bool {
    guard let format = CMSampleBufferGetFormatDescription(sample) else { return false }

    if let decoder, !VTDecompressionSessionCanAcceptFormatDescription(decoder, formatDescription: format) {
      VTDecompressionSessionInvalidate(decoder)
      self.decoder = nil
    }

    if decoder == nil {
      let surfaces = [kCVPixelBufferIOSurfacePropertiesKey: [String: Any]()] as CFDictionary

      VTDecompressionSessionCreate(
        allocator: nil, formatDescription: format, decoderSpecification: nil, imageBufferAttributes: surfaces,
        outputCallback: nil, decompressionSessionOut: &decoder)
    }

    guard let decoder else { return false }

    let decoded = DecodedFrame()
    let status = VTDecompressionSessionDecodeFrame(decoder, sampleBuffer: sample, flags: [], infoFlagsOut: nil) {
      status, _, image, _, _ in
      if status == noErr { decoded.surface = image.flatMap { CVPixelBufferGetIOSurface($0)?.takeUnretainedValue() } }
    }

    VTDecompressionSessionWaitForAsynchronousFrames(decoder)

    guard status == noErr, let surface = decoded.surface else {
      VTDecompressionSessionInvalidate(decoder)
      self.decoder = nil

      return false
    }

    layer.contents = surface

    return true
  }
}

// oxlint-disable-next-line visor/comments -- VideoToolbox decodes synchronously without the asynchronous flag
/// Where the decoder's callback leaves its frame; it runs before the decode call returns, as the frame is decoded
/// without the asynchronous flag.
nonisolated private final class DecodedFrame: @unchecked Sendable {
  var surface: IOSurface?
}

@MainActor
final class DeviceInputSender {
  private let id: String
  private let client: VisorClient
  private let report: (String?) -> Void
  private var queue: [DeviceInput] = []
  private var sending = false

  init(id: String, client: VisorClient, report: @escaping (String?) -> Void) {
    self.id = id
    self.client = client
    self.report = report
  }

  func send(_ input: DeviceInput) {
    if input.isMove, queue.last?.isMove == true {
      queue[queue.count - 1] = input
    } else {
      queue.append(input)
    }

    flush()
  }

  private func flush() {
    guard !sending, !queue.isEmpty else { return }

    let events = Array(queue.prefix(DeviceInput.batch))

    queue.removeFirst(events.count)
    sending = true

    Task {
      do {
        try await client.sendDeviceInput(id, events)
        report(nil)
      } catch {
        queue = []
        report(error.localizedDescription)
      }

      sending = false
      flush()
    }
  }
}

private struct DeviceSurface: NSViewRepresentable {
  let layer: CALayer
  let send: (DeviceInput) -> Void

  func makeNSView(context: Context) -> SurfaceView {
    let view = SurfaceView()

    view.wantsLayer = true
    view.layer?.addSublayer(layer)
    view.send = send

    return view
  }

  func updateNSView(_ view: SurfaceView, context: Context) {
    view.send = send
  }

  final class SurfaceView: NSView {
    var send: (DeviceInput) -> Void = { _ in }
    private var touching = false

    override var isFlipped: Bool { true }
    override var acceptsFirstResponder: Bool { true }
    override var focusRingMaskBounds: NSRect { bounds }

    override func drawFocusRingMask() { bounds.fill() }

    override func layout() {
      super.layout()
      CATransaction.begin()
      CATransaction.setDisableActions(true)
      for sublayer in layer?.sublayers ?? [] { sublayer.frame = bounds }
      CATransaction.commit()
    }

    override func mouseDown(with event: NSEvent) {
      window?.makeFirstResponder(self)
      touching = true
      touch(.begin, event)
    }

    override func mouseDragged(with event: NSEvent) {
      if touching { touch(.move, event) }
    }

    override func mouseUp(with event: NSEvent) {
      guard touching else { return }

      touching = false
      touch(.end, event)
    }

    override func keyDown(with event: NSEvent) {
      if !key(.down, event) { super.keyDown(with: event) }
    }

    override func keyUp(with event: NSEvent) {
      if !key(.up, event) { super.keyUp(with: event) }
    }

    override func flagsChanged(with event: NSEvent) {
      guard let (code, flag) = Self.modifiers[event.keyCode] else { return super.flagsChanged(with: event) }

      let name = code.hasPrefix("Shift") ? "Shift" : code.hasPrefix("Control") ? "Control" : "Alt"

      send(.key(event.modifierFlags.contains(flag) ? .down : .up, code: code, key: name))
    }

    private func touch(_ phase: DeviceInput.TouchPhase, _ event: NSEvent) {
      let point = convert(event.locationInWindow, from: nil)

      guard bounds.width > 0, bounds.height > 0 else { return }

      send(.touch(phase, x: point.x / bounds.width, y: point.y / bounds.height))
    }

    private func key(_ phase: DeviceInput.KeyPhase, _ event: NSEvent) -> Bool {
      guard !event.modifierFlags.contains(.command), let code = Self.codes[event.keyCode] else { return false }

      send(.key(phase, code: code, key: Self.names[code] ?? event.characters ?? ""))

      return true
    }

    private static let modifiers: [UInt16: (String, NSEvent.ModifierFlags)] = [
      56: ("ShiftLeft", .shift), 60: ("ShiftRight", .shift), 59: ("ControlLeft", .control),
      62: ("ControlRight", .control), 58: ("AltLeft", .option), 61: ("AltRight", .option),
    ]

    // oxlint-disable-next-line visor/comments -- device input takes DOM KeyboardEvent key names
    /// `KeyboardEvent.key` for keys that type no character.
    private static let names = [
      "Enter": "Enter", "Tab": "Tab", "Space": " ", "Backspace": "Backspace", "Escape": "Escape", "Delete": "Delete",
      "ArrowLeft": "ArrowLeft", "ArrowRight": "ArrowRight", "ArrowDown": "ArrowDown", "ArrowUp": "ArrowUp",
      "Home": "Home", "End": "End", "PageUp": "PageUp", "PageDown": "PageDown",
    ]

    // oxlint-disable-next-line visor/comments -- Mac virtual key codes are positional; device input takes DOM KeyboardEvent codes
    /// The Mac's key codes as `KeyboardEvent.code`, by their place on a US keyboard.
    private static let codes: [UInt16: String] = {
      var codes: [UInt16: String] = [
        18: "Digit1", 19: "Digit2", 20: "Digit3", 21: "Digit4", 23: "Digit5", 22: "Digit6", 26: "Digit7",
        28: "Digit8", 25: "Digit9", 29: "Digit0", 27: "Minus", 24: "Equal", 33: "BracketLeft", 30: "BracketRight",
        42: "Backslash", 41: "Semicolon", 39: "Quote", 43: "Comma", 47: "Period", 44: "Slash", 50: "Backquote",
        36: "Enter", 76: "Enter", 48: "Tab", 49: "Space", 51: "Backspace", 53: "Escape", 117: "Delete",
        123: "ArrowLeft", 124: "ArrowRight", 125: "ArrowDown", 126: "ArrowUp", 115: "Home", 119: "End",
        116: "PageUp", 121: "PageDown",
      ]
      let letters: [(UInt16, Character)] = [
        (0, "A"), (11, "B"), (8, "C"), (2, "D"), (14, "E"), (3, "F"), (5, "G"), (4, "H"), (34, "I"), (38, "J"),
        (40, "K"), (37, "L"), (46, "M"), (45, "N"), (31, "O"), (35, "P"), (12, "Q"), (15, "R"), (1, "S"),
        (17, "T"), (32, "U"), (9, "V"), (13, "W"), (7, "X"), (16, "Y"), (6, "Z"),
      ]

      for (code, letter) in letters { codes[code] = "Key\(letter)" }

      return codes
    }()
  }
}
