import AVFAudio
import CoreMedia
import Foundation
import Speech

/// The mic and Visor's voice in one voice-processing audio engine, so the echo canceller takes Visor's
/// own voice out of what the mic hears and the owner can talk over it. Speech is transcribed on the
/// device as it's heard, continuously, with Apple's SpeechAnalyzer.
nonisolated final class VoiceEngine: @unchecked Sendable {
  struct Heard: Sendable {
    var text: String
    var level: Float
  }

  private let engine = AVAudioEngine()
  private let voice = AVAudioPlayerNode()
  private var input: AsyncStream<AnalyzerInput>.Continuation?
  private var analyzer: SpeechAnalyzer?
  private var reading: Task<Void, Never>?
  private var analyzing: Task<Void, Error>?
  private var finished = ""
  private var volatile = ""
  private var lastWords = Date.distantPast
  /// How far into the audio the latest result reached, and how far `take()` has taken.
  private var reached = CMTime.zero
  private var taken = CMTime.zero
  private var transcribing: Error?
  private let lock = NSLock()

  /// What the owner has said since the last `take()`, as it's heard.
  var heard: String { lock.withLock { (finished + volatile).trimmingCharacters(in: .whitespacesAndNewlines) } }

  /// When words last arrived, to tell a pause that ends the owner's turn.
  var sinceWords: TimeInterval { lock.withLock { Date().timeIntervalSince(lastWords) } }

  /// Why transcription stopped, when it failed rather than being stopped.
  var failure: Error? { lock.withLock { transcribing } }

  /// Starts the mic and transcription, reporting what's heard and the mic's level as they change.
  func start(update: @escaping @Sendable (Heard) -> Void) async throws {
    let session = AVAudioSession.sharedInstance()

    try session.setCategory(.playAndRecord, mode: .voiceChat, options: [.defaultToSpeaker, .allowBluetoothHFP])
    try session.setActive(true, options: .notifyOthersOnDeactivation)

    // The echo canceller, which hears what this engine plays and takes it out of the mic. The
    // simulator has no voice processing to give.
    #if !targetEnvironment(simulator)
      try engine.inputNode.setVoiceProcessingEnabled(true)
    #endif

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

    try await analyzer.prepareToAnalyze(in: format)

    reading = Task { [weak self] in
      guard let self else { return }

      do {
        for try await result in transcriber.results {
          let text = String(result.text.characters)

          lock.withLock {
            // A result for audio already taken, like the final version of words already sent,
            // would hand them back as the next turn.
            guard CMTimeCompare(result.range.end, taken) > 0 else { return }

            let before = finished + volatile

            if result.isFinal {
              finished += text
              volatile = ""
            } else {
              volatile = text
            }

            reached = CMTimeMaximum(reached, result.range.end)

            // Only new words count as talking: the transcriber keeps revising and finalizing for a
            // while after the owner stops, which would otherwise hold their pause open.
            let after = finished + volatile

            if after.trimmingCharacters(in: .whitespaces) != before.trimmingCharacters(in: .whitespaces) {
              lastWords = Date()
            }
          }

          update(Heard(text: heard, level: 0))
        }
      } catch is CancellationError {
      } catch {
        lock.withLock { transcribing = error }
      }
    }

    engine.attach(voice)
    engine.connect(voice, to: engine.mainMixerNode, format: nil)
    engine.inputNode.installTap(onBus: 0, bufferSize: 2048, format: hardware) { [weak self] buffer, _ in
      guard let self else { return }

      update(Heard(text: heard, level: Self.level(buffer)))

      if let converted = Self.convert(buffer, with: converter, to: format) {
        input?.yield(AnalyzerInput(buffer: converted))
      }
    }

    engine.prepare()
    try engine.start()
    analyzing = Task { try await analyzer.analyzeSequence(stream) }
  }

  /// What the owner said, and starts listening for what comes next.
  func take() -> String {
    lock.withLock {
      let said = (finished + volatile).trimmingCharacters(in: .whitespacesAndNewlines)

      finished = ""
      volatile = ""
      taken = reached

      return said
    }
  }

  /// Plays Visor's voice through the engine, so the echo canceller knows it; returns when it ends or
  /// stops, and throws when the clip can't be read.
  func play(_ audio: Data) async throws {
    let file = FileManager.default.temporaryDirectory.appending(path: "visor-voice-\(UUID().uuidString)")

    defer { try? FileManager.default.removeItem(at: file) }

    try audio.write(to: file)

    let clip = try AVAudioFile(forReading: file)

    guard
      let buffer = AVAudioPCMBuffer(pcmFormat: clip.processingFormat, frameCapacity: AVAudioFrameCount(clip.length))
    else { throw CocoaError(.fileReadCorruptFile) }

    try clip.read(into: buffer)
    await play(buffer)
  }

  /// Speaks with the phone's own voice, through the engine, when Visor can't.
  func say(_ text: String) async {
    let synthesizer = AVSpeechSynthesizer()
    var buffers: [AVAudioPCMBuffer] = []

    await withCheckedContinuation { (done: CheckedContinuation<Void, Never>) in
      var resumed = false

      synthesizer.write(AVSpeechUtterance(string: text)) { buffer in
        guard let pcm = buffer as? AVAudioPCMBuffer else { return }

        if pcm.frameLength == 0 {
          if !resumed {
            resumed = true
            done.resume()
          }
        } else {
          buffers.append(pcm)
        }
      }
    }

    for buffer in buffers where voice.engine != nil && !Task.isCancelled {
      await play(buffer)
    }
  }

  private func play(_ buffer: AVAudioPCMBuffer) async {
    let output = engine.mainMixerNode.outputFormat(forBus: 0)
    let ready = Self.convert(buffer, with: AVAudioConverter(from: buffer.format, to: output), to: output) ?? buffer

    voice.play()

    await withCheckedContinuation { (done: CheckedContinuation<Void, Never>) in
      voice.scheduleBuffer(ready, completionCallbackType: .dataPlayedBack) { _ in done.resume() }
    }
  }

  /// Stops Visor's voice at once, as when the owner talks over it.
  func hush() { voice.stop() }

  func stop() {
    voice.stop()

    if engine.isRunning {
      engine.inputNode.removeTap(onBus: 0)
      engine.stop()
    }

    input?.finish()
    input = nil
    reading?.cancel()
    analyzing?.cancel()
    try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
  }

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
