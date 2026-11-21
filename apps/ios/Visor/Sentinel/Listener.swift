import AVFAudio
import Foundation
import Speech

/// Hears the owner through the mic and transcribes on the device as they speak, with Apple's
/// SpeechAnalyzer. It stops on its own after a pause once something was said.
nonisolated final class Listener: @unchecked Sendable {
  struct Update: Sendable {
    var text: String
    var level: Float
  }

  private let engine = AVAudioEngine()
  private var input: AsyncStream<AnalyzerInput>.Continuation?
  private var analyzer: SpeechAnalyzer?
  private var finished = ""
  private var volatile = ""
  private var lastVoice = Date()
  private var heardSomething = false
  private let lock = NSLock()

  /// How long a pause ends the request, once something was said.
  static let pause: TimeInterval = 1.6

  /// Listens until a pause or `stop()`, reporting the words and the mic's level as they change.
  /// Gives the whole text.
  func listen(update: @escaping @Sendable (Update) -> Void) async throws -> String {
    let session = AVAudioSession.sharedInstance()

    try session.setCategory(.playAndRecord, mode: .measurement, options: [.defaultToSpeaker, .allowBluetoothHFP])
    try session.setActive(true, options: .notifyOthersOnDeactivation)

    let locale = await SpeechTranscriber.supportedLocale(equivalentTo: .current) ?? Locale(identifier: "en-US")
    let transcriber = SpeechTranscriber(locale: locale, preset: .progressiveTranscription)

    if let install = try await AssetInventory.assetInstallationRequest(supporting: [transcriber]) {
      try await install.downloadAndInstall()
    }

    let analyzer = SpeechAnalyzer(modules: [transcriber])
    let hardware = engine.inputNode.outputFormat(forBus: 0)
    let format =
      await SpeechAnalyzer.bestAvailableAudioFormat(compatibleWith: [transcriber], considering: hardware) ?? hardware
    let converter = AVAudioConverter(from: hardware, to: format)
    let (stream, continuation) = AsyncStream<AnalyzerInput>.makeStream()

    self.analyzer = analyzer
    input = continuation
    lastVoice = Date()

    try await analyzer.prepareToAnalyze(in: format)

    let reading = Task {
      for try await result in transcriber.results {
        let text = String(result.text.characters)

        lock.withLock {
          if result.isFinal {
            finished += text
            volatile = ""
          } else {
            volatile = text
          }

          if !text.trimmingCharacters(in: .whitespaces).isEmpty {
            heardSomething = true
            lastVoice = Date()
          }
        }

        update(Update(text: current, level: 0))
      }
    }

    engine.inputNode.installTap(onBus: 0, bufferSize: 2048, format: hardware) { [weak self] buffer, _ in
      guard let self else { return }

      let level = Self.level(buffer)

      update(Update(text: current, level: level))

      if level > 0.08 { lock.withLock { lastVoice = Date() } }

      if let converted = Self.convert(buffer, with: converter, to: format) {
        input?.yield(AnalyzerInput(buffer: converted))
      }
    }

    engine.prepare()
    try engine.start()

    let analyzing = Task { try await analyzer.analyzeSequence(stream) }

    // Stops after a pause once something was said, or when `stop()` ends the input.
    while input != nil {
      try await Task.sleep(for: .milliseconds(200))

      let quiet = lock.withLock { heardSomething && Date().timeIntervalSince(lastVoice) > Self.pause }

      if quiet { stopInput() }
    }

    _ = try? await analyzing.value
    try? await analyzer.finalizeAndFinishThroughEndOfInput()
    _ = try? await reading.value

    return current.trimmingCharacters(in: .whitespacesAndNewlines)
  }

  /// Ends listening now, as "Done talking" does.
  func stop() { stopInput() }

  private func stopInput() {
    lock.withLock {
      if engine.isRunning {
        engine.inputNode.removeTap(onBus: 0)
        engine.stop()
      }

      input?.finish()
      input = nil
    }
  }

  private var current: String { lock.withLock { finished + volatile } }

  private static func level(_ buffer: AVAudioPCMBuffer) -> Float {
    guard let samples = buffer.floatChannelData?[0], buffer.frameLength > 0 else { return 0 }

    var sum: Float = 0

    for index in 0..<Int(buffer.frameLength) { sum += samples[index] * samples[index] }

    return min(1, sqrt(sum / Float(buffer.frameLength)) * 8)
  }

  private static func convert(
    _ buffer: AVAudioPCMBuffer, with converter: AVAudioConverter?, to format: AVAudioFormat
  ) -> AVAudioPCMBuffer? {
    guard let converter else { return buffer }

    let ratio = format.sampleRate / buffer.format.sampleRate
    let capacity = AVAudioFrameCount(Double(buffer.frameLength) * ratio) + 1

    guard let output = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: capacity) else { return nil }

    var given = false
    var error: NSError?

    converter.convert(to: output, error: &error) { _, status in
      if given {
        status.pointee = .noDataNow

        return nil
      }

      given = true
      status.pointee = .haveData

      return buffer
    }

    return error == nil ? output : nil
  }
}
