import AVFAudio
import CoreMedia
import Foundation
import Speech
import WhisperCore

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
  /// How far the transcriber's results are final, as far as the results loop has read them.
  private var finalThrough = CMTime.zero
  /// How far `finalize` has been asked to finish and has returned.
  private var finalized = CMTime.zero
  /// The host time the mic's audio has come through the tap up to.
  private var heardThrough: UInt64 = 0
  private var transcribing: Error?
  private var sounded = false
  private var tapped = false
  private var capturing = false
  private var preRollSamples: Int?
  private var peakLevel: Float = 0
  private var samples: [Float] = []
  private let lock = NSLock()

  deinit {
    stop()
  }

  var heard: String { lock.withLock { (finished + volatile).trimmingCharacters(in: .whitespacesAndNewlines) } }

  var sinceWords: TimeInterval { lock.withLock { Date().timeIntervalSince(lastWords) } }

  var cancelsEcho: Bool { engine.inputNode.isVoiceProcessingEnabled }

  var failure: Error? { lock.withLock { transcribing } }

  /// The loudest buffer since the last ask, so a check between buffers doesn't miss a syllable.
  func takePeakLevel() -> Float {
    lock.withLock {
      let peak = peakLevel

      peakLevel = 0

      return peak
    }
  }

  func start(
    withPlayback: Bool, cancellingEcho: Bool, appleSpeech: Bool, update: @escaping @Sendable (Heard) -> Void
  ) async throws {
    let use: AudioSession.Use = withPlayback ? .voiceChat : .dictation

    try AudioSession.start(use)
    lock.withLock { audioUse = use }

    do {
      let format: AVAudioFormat
      let stream: AsyncStream<AnalyzerInput>?

      if appleSpeech {
        let prepared = try await prepareSpeech(update: update)

        format = prepared.format
        stream = prepared.stream
      } else {
        guard
          let whisperFormat = AVAudioFormat(
            commonFormat: .pcmFormatFloat32, sampleRate: WhisperRunner.sampleRate, channels: 1, interleaved: false)
        else { throw AudioUnavailable() }

        format = whisperFormat
        stream = nil
      }

      try Task.checkCancellation()

      // The echo canceller, which hears what this engine plays and takes it out of the mic, so the
      // owner can talk over Visor hands-free. A held turn hushes Visor first and dictation plays
      // nothing, so both skip it, and the gain control and second of waiting that come with it. On a
      // phone, voice processing can leave the mic silent with no error, so without sound soon it
      // resets and listens without it. The simulator has none to give.
      #if targetEnvironment(simulator)
        try listen(
          cancellingEcho: false, withPlayback: withPlayback, appleSpeech: appleSpeech, into: format, update: update)
      #else
        if cancellingEcho {
          try listen(
            cancellingEcho: true, withPlayback: withPlayback, appleSpeech: appleSpeech, into: format, update: update)

          if await !soundArrives(within: .seconds(1)) {
            try Task.checkCancellation()
            stopInput()
            engine.reset()
            try listen(
              cancellingEcho: false, withPlayback: withPlayback, appleSpeech: appleSpeech, into: format, update: update)
          }
        } else {
          try listen(
            cancellingEcho: false, withPlayback: withPlayback, appleSpeech: appleSpeech, into: format, update: update)
        }
      #endif

      try Task.checkCancellation()

      if let analyzer, let stream {
        let task = Task { [weak self] in
          do {
            _ = try await analyzer.analyzeSequence(stream)
          } catch is CancellationError {
          } catch {
            self?.lock.withLock { self?.transcribing = error }
          }
        }

        lock.withLock { analyzing = task }
      }
    } catch {
      stop()
      throw error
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
    lock.withLock { input = continuation }
    try await analyzer.prepareToAnalyze(in: format)

    let task = Task { [weak self] in
      do {
        for try await result in transcriber.results {
          guard let self else { break }

          let text = String(result.text.characters)
          let current = self.lock.withLock { () -> String in
            self.finalThrough = CMTimeMaximum(self.finalThrough, result.resultsFinalizationTime)

            // A result for audio already taken, like the final version of words already sent,
            // would hand them back as the next turn.
            guard CMTimeCompare(result.range.end, self.taken) > 0 else {
              return (self.finished + self.volatile).trimmingCharacters(in: .whitespacesAndNewlines)
            }

            let before = self.finished + self.volatile

            if result.isFinal {
              self.finished += text
              self.volatile = ""
            } else {
              self.volatile = text
            }

            self.reached = CMTimeMaximum(self.reached, result.range.end)

            // Only new words count as talking: the transcriber keeps revising and finalizing for a
            // while after the owner stops, which would otherwise hold their pause open.
            let after = self.finished + self.volatile

            if after.trimmingCharacters(in: .whitespaces) != before.trimmingCharacters(in: .whitespaces) {
              self.lastWords = Date()
            }

            return after.trimmingCharacters(in: .whitespacesAndNewlines)
          }

          update(Heard(text: current, level: 0))
        }
      } catch is CancellationError {
      } catch {
        self?.lock.withLock { self?.transcribing = error }
      }
    }

    lock.withLock { reading = task }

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

    try engine.inputNode.installAudioTap(onBus: 0, bufferSize: 2048, format: hardware) { [weak self] tapped, when in
      guard let self else { return }

      let buffer = AVAudioPCMBuffer(copying: tapped)
      let level = PCM.level(buffer)
      let through = PCM.end(of: buffer, at: when)

      lock.withLock {
        sounded = true
        peakLevel = max(peakLevel, level)
        heardThrough = through
      }
      update(Heard(text: heard, level: level))

      guard let converted = PCM.convert(buffer, with: converter, to: format) else { return }

      if appleSpeech {
        let continuation = lock.withLock { () -> AsyncStream<AnalyzerInput>.Continuation? in
          fed = CMTimeAdd(
            fed, CMTime(value: CMTimeValue(converted.frameLength), timescale: CMTimeScale(format.sampleRate)))

          return input
        }

        continuation?.yield(AnalyzerInput(buffer: converted))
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

    lock.withLock { tapped = true }
    engine.prepare()
    try engine.start()
  }

  #if !targetEnvironment(simulator)
    private func soundArrives(within wait: Duration) async -> Bool {
      await Self.wait(atMost: wait) { lock.withLock { sounded } }

      return lock.withLock { sounded }
    }
  #endif

  private static func wait(atMost limit: Duration, until done: () -> Bool) async {
    let until = ContinuousClock.now + limit

    while !done(), !Task.isCancelled, ContinuousClock.now < until {
      try? await Task.sleep(for: .milliseconds(10))
    }
  }

  /// The hardware hands audio over a buffer at a time, so the owner's last syllable is still on its way.
  private func catchUp() async {
    let now = mach_absolute_time()

    await Self.wait(atMost: .milliseconds(300)) { lock.withLock { !tapped || heardThrough >= now } }
  }

  /// Ends a held turn but keeps the transcriber running for the next.
  func finishTurn() async -> String {
    await catchUp()

    let through = lock.withLock { fed }

    if let analyzer {
      Task { [weak self] in
        try? await analyzer.finalize(through: through)

        guard let self else { return }

        lock.withLock { finalized = CMTimeMaximum(finalized, through) }
      }

      // finalize can return before the results loop reads its words, and can stall, so wait on the loop.
      await Self.wait(atMost: .seconds(1)) {
        lock.withLock {
          CMTimeCompare(finalThrough, through) >= 0 || (CMTimeCompare(finalized, through) >= 0 && volatile.isEmpty)
        }
      }
    }

    return take()
  }

  func finishCapture() async -> [Float] {
    await catchUp()

    return takeSamples()
  }

  func beginCapture(preRollSeconds: Double? = nil) {
    lock.withLock {
      samples = []
      preRollSamples = preRollSeconds.map { Int($0 * WhisperRunner.sampleRate) }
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

  func finishSpeech() async -> String {
    stopInput()

    let continuation = lock.withLock { () -> AsyncStream<AnalyzerInput>.Continuation? in
      let current = input

      input = nil

      return current
    }

    continuation?.finish()

    let reader = lock.withLock { reading }

    if let analyzer {
      do {
        try await analyzer.finalizeAndFinishThroughEndOfInput()
      } catch {
        reader?.cancel()
      }
    }

    if let reader {
      await withTaskCancellationHandler {
        await reader.value
      } onCancel: {
        reader.cancel()
      }

      lock.withLock { reading = nil }
    }

    return take()
  }

  /// Closes what was heard so far, so earlier words, like Visor's own, don't run on into the next turn.
  func take(skippingEcho: Bool = false) -> String {
    let (said, through) = lock.withLock {
      let said = (finished + volatile).trimmingCharacters(in: .whitespacesAndNewlines)

      finished = ""
      volatile = ""
      taken = CMTimeMaximum(reached, skippingEcho ? CMTimeAdd(fed, Self.echoTail) : fed)

      return (said, fed)
    }

    if let analyzer { Task { try? await analyzer.finalize(through: through) } }

    return said
  }

  // The tail of Visor's own voice lands a moment after it stops.
  private static let echoTail = CMTime(seconds: 0.4, preferredTimescale: 1000)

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
    let ready = PCM.convert(buffer, with: AVAudioConverter(from: buffer.format, to: output), to: output) ?? buffer

    try voice.playAudio()

    await withCheckedContinuation { (done: CheckedContinuation<Void, Never>) in
      voice.scheduleBuffer(ready, completionCallbackType: .dataPlayedBack) { _ in done.resume() }
    }
  }

  func hush() { voice.stop() }

  func stop() {
    if voice.engine != nil { voice.stop() }

    stopInput()

    let (continuation, reader, runner, use) = lock.withLock {
      capturing = false
      preRollSamples = nil
      peakLevel = 0
      samples = []
      let state = (input, reading, analyzing, audioUse)

      input = nil
      reading = nil
      analyzing = nil
      audioUse = nil

      return state
    }

    analyzer = nil
    continuation?.finish()
    reader?.cancel()
    runner?.cancel()

    if let use { AudioSession.end(use) }
  }

  private func stopInput() {
    let hadTap = lock.withLock {
      let current = tapped

      tapped = false

      return current
    }

    if hadTap { engine.inputNode.removeTap(onBus: 0) }

    if engine.isRunning { engine.stop() }
  }

}

private nonisolated enum PCM {
  /// The host time a tapped buffer's audio runs to, or now when the tap doesn't say when it began.
  static func end(of buffer: AVAudioPCMBuffer, at time: AVAudioTime) -> UInt64 {
    guard time.isHostTimeValid else { return mach_absolute_time() }

    return time.hostTime
      + AVAudioTime.hostTime(forSeconds: Double(buffer.frameLength) / buffer.format.sampleRate)
  }

  static func level(_ buffer: AVAudioPCMBuffer) -> Float {
    guard let samples = buffer.floatChannelData?[0], buffer.frameLength > 0 else { return 0 }

    var sum: Float = 0

    for index in 0..<Int(buffer.frameLength) { sum += samples[index] * samples[index] }

    return min(1, sqrt(sum / Float(buffer.frameLength)) * 8)
  }

  static func convert(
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
