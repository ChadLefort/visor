import AVFAudio
import CoreMedia
import Foundation
import Speech

/// The mic and Visor's voice in one voice-processing audio engine, so the echo canceller takes Visor's
/// own voice out of what the mic hears and the owner can talk over it. Speech is either transcribed
/// continuously on-device with Apple's SpeechAnalyzer or captured as 16 kHz Float32 PCM for Whisper.
nonisolated final class VoiceEngine: @unchecked Sendable {
  struct Heard: Sendable {
    var text: String
    var level: Float
  }

  struct AudioUnavailable: LocalizedError {
    var errorDescription: String? { "Couldn't read audio from the microphone." }
  }

  private let engine = AVAudioEngine()
  private let voice = AVAudioPlayerNode()
  private var input: AsyncStream<AnalyzerInput>.Continuation?
  private var analyzer: SpeechAnalyzer?
  private var audioUse: AudioSession.Use?
  private var reading: Task<Void, Never>?
  private var analyzing: Task<Void, Never>?
  private var finished = ""
  private var volatile = ""
  private var lastWords = Date.distantPast
  private var reached = CMTime.zero
  private var taken = CMTime.zero
  /// How much audio the transcriber has been handed, in its own frames.
  private var fed = CMTime.zero
  private var transcribing: Error?
  private var sounded = false
  private var capturing = false
  private var preRollSamples: Int?
  private var currentLevel: Float = 0
  private var samples: [Float] = []
  private let lock = NSLock()

  var heard: String { lock.withLock { (finished + volatile).trimmingCharacters(in: .whitespacesAndNewlines) } }

  var sinceWords: TimeInterval { lock.withLock { Date().timeIntervalSince(lastWords) } }

  var cancelsEcho: Bool { engine.inputNode.isVoiceProcessingEnabled }

  var failure: Error? { lock.withLock { transcribing } }

  var latestLevel: Float { lock.withLock { currentLevel } }

  func start(
    withPlayback: Bool = true, appleSpeech: Bool = true, update: @escaping @Sendable (Heard) -> Void
  ) async throws {
    let use: AudioSession.Use = withPlayback ? .voiceChat : .dictation

    audioUse = use
    try AudioSession.start(use)

    let format: AVAudioFormat
    let stream: AsyncStream<AnalyzerInput>?

    if appleSpeech {
      let prepared = try await prepareSpeech(update: update)

      format = prepared.format
      stream = prepared.stream
    } else {
      guard
        let whisperFormat = AVAudioFormat(
          commonFormat: .pcmFormatFloat32, sampleRate: 16_000, channels: 1, interleaved: false)
      else { throw AudioUnavailable() }

      format = whisperFormat
      stream = nil
    }

    // The echo canceller, which hears what this engine plays and takes it out of the mic, so the
    // owner can talk over Visor. Dictation never plays audio back, so it skips voice processing.
    // On a phone, voice processing can leave the mic silent with no error, so without sound soon
    // it resets and listens without it. The simulator has none to give.
    #if targetEnvironment(simulator)
      try listen(
        cancellingEcho: false, withPlayback: withPlayback, appleSpeech: appleSpeech, into: format, update: update)
    #else
      if withPlayback {
        try listen(cancellingEcho: true, withPlayback: true, appleSpeech: appleSpeech, into: format, update: update)

        if await !soundArrives(within: .seconds(1)) {
          engine.inputNode.removeTap(onBus: 0)
          engine.stop()
          engine.reset()
          try listen(cancellingEcho: false, withPlayback: true, appleSpeech: appleSpeech, into: format, update: update)
        }
      } else {
        try listen(cancellingEcho: false, withPlayback: false, appleSpeech: appleSpeech, into: format, update: update)
      }
    #endif

    if let analyzer, let stream {
      analyzing = Task { [weak self] in
        do {
          _ = try await analyzer.analyzeSequence(stream)
        } catch is CancellationError {
        } catch {
          self?.lock.withLock { self?.transcribing = error }
        }
      }
    }
  }

  private func prepareSpeech(
    update: @escaping @Sendable (Heard) -> Void
  ) async throws -> (format: AVAudioFormat, stream: AsyncStream<AnalyzerInput>) {
    let locale = await SpeechTranscriber.supportedLocale(equivalentTo: .current) ?? Locale(identifier: "en-US")
    let transcriber = SpeechTranscriber(locale: locale, preset: .progressiveTranscription)

    if let install = try await AssetInventory.assetInstallationRequest(supporting: [transcriber]) {
      try await install.downloadAndInstall()
    }

    let analyzer = SpeechAnalyzer(modules: [transcriber])
    let natural = engine.inputNode.outputFormat(forBus: 0)
    let format =
      await SpeechAnalyzer.bestAvailableAudioFormat(compatibleWith: [transcriber], considering: natural) ?? natural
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

    return (format, stream)
  }

  private func listen(
    cancellingEcho: Bool, withPlayback: Bool, appleSpeech: Bool, into format: AVAudioFormat,
    update: @escaping @Sendable (Heard) -> Void
  ) throws {
    if engine.inputNode.isVoiceProcessingEnabled != cancellingEcho {
      try engine.inputNode.setVoiceProcessingEnabled(cancellingEcho)
    }

    let hardware = engine.inputNode.outputFormat(forBus: 0)

    guard hardware.sampleRate > 0, hardware.channelCount > 0 else { throw AudioUnavailable() }

    let converter: AVAudioConverter?

    if hardware == format {
      converter = nil
    } else {
      guard let built = AVAudioConverter(from: hardware, to: format) else { throw AudioUnavailable() }

      converter = built
    }

    if withPlayback {
      if voice.engine == nil { engine.attach(voice) }

      try engine.connectNode(voice, to: engine.mainMixerNode, format: nil)
    }

    try engine.inputNode.installAudioTap(onBus: 0, bufferSize: 2048, format: hardware) { [weak self] tapped, _ in
      guard let self else { return }

      let buffer = AVAudioPCMBuffer(copying: tapped)
      let level = Self.level(buffer)

      lock.withLock {
        sounded = true
        currentLevel = level
      }
      update(Heard(text: heard, level: level))

      guard let converted = Self.convert(buffer, with: converter, to: format) else { return }

      if appleSpeech {
        lock.withLock {
          fed = CMTimeAdd(
            fed, CMTime(value: CMTimeValue(converted.frameLength), timescale: CMTimeScale(format.sampleRate)))
        }
        input?.yield(AnalyzerInput(buffer: converted))
      } else if let data = converted.floatChannelData?[0] {
        let chunk = UnsafeBufferPointer(start: data, count: Int(converted.frameLength))

        lock.withLock {
          guard capturing else { return }

          samples.append(contentsOf: chunk)

          if let cap = preRollSamples, samples.count > cap {
            samples.removeFirst(samples.count - cap)
          }
        }
      }
    }

    engine.prepare()
    try engine.start()
  }

  #if !targetEnvironment(simulator)
    private func soundArrives(within wait: Duration) async -> Bool {
      let until = ContinuousClock.now + wait

      while ContinuousClock.now < until {
        if lock.withLock({ sounded }) { return true }

        try? await Task.sleep(for: .milliseconds(50))
      }

      return lock.withLock { sounded }
    }
  #endif

  func beginCapture(preRollSeconds: Double? = nil) {
    lock.withLock {
      samples = []
      preRollSamples = preRollSeconds.map { Int($0 * 16_000) }
      capturing = true
    }
  }

  /// Keeps the pre-roll already buffered and appends every sample after once speech starts.
  func lockCapture() {
    lock.withLock { preRollSamples = nil }
  }

  func takeSamples() -> [Float] {
    lock.withLock {
      capturing = false
      preRollSamples = nil
      let recorded = samples

      samples = []

      return recorded
    }
  }

  /// Stops mic capture, finishes the SpeechAnalyzer input stream, and returns the final transcript.
  func finishSpeech() async -> String {
    if engine.isRunning {
      engine.inputNode.removeTap(onBus: 0)
      engine.stop()
    }

    input?.finish()
    input = nil

    if let analyzer { try? await analyzer.finalizeAndFinishThroughEndOfInput() }

    // Give the results consumer a brief moment to fold the last finalized segment.
    try? await Task.sleep(for: .milliseconds(150))

    return take()
  }

  func take() -> String {
    lock.withLock {
      let said = (finished + volatile).trimmingCharacters(in: .whitespacesAndNewlines)

      finished = ""
      volatile = ""
      // Everything the mic has heard so far, and a moment of the room's echo after it, even if the
      // transcriber hasn't caught up yet: the tail of Visor's own voice lands after it stops.
      taken = CMTimeMaximum(reached, CMTimeAdd(fed, CMTime(seconds: 0.4, preferredTimescale: 1000)))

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
    try await play(buffer)
  }

  func say(_ text: String) async throws {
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
      try await play(buffer)
    }
  }

  private func play(_ buffer: AVAudioPCMBuffer) async throws {
    let output = engine.mainMixerNode.outputFormat(forBus: 0)
    let ready = Self.convert(buffer, with: AVAudioConverter(from: buffer.format, to: output), to: output) ?? buffer

    try voice.playAudio()

    await withCheckedContinuation { (done: CheckedContinuation<Void, Never>) in
      voice.scheduleBuffer(ready, completionCallbackType: .dataPlayedBack) { _ in done.resume() }
    }
  }

  func hush() { voice.stop() }

  func stop() {
    if voice.engine != nil { voice.stop() }

    if engine.isRunning {
      engine.inputNode.removeTap(onBus: 0)
      engine.stop()
    }

    lock.withLock {
      capturing = false
      preRollSamples = nil
      currentLevel = 0
      samples = []
    }
    input?.finish()
    input = nil
    reading?.cancel()
    analyzing?.cancel()

    if let audioUse {
      AudioSession.end(audioUse)
      self.audioUse = nil
    }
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

    return error == nil && output.frameLength > 0 ? output : nil
  }
}
