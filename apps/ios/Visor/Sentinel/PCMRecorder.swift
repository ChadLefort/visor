import AVFAudio
import Foundation

/// Records microphone audio into 16 kHz mono Float32 PCM samples for Whisper while reporting RMS
/// levels for the waveform bars.
nonisolated final class PCMRecorder: @unchecked Sendable {
  struct Failure: LocalizedError {
    let message: String
    var errorDescription: String? { message }
  }

  private let engine = AVAudioEngine()
  private let lock = NSLock()
  private var samples: [Float] = []
  private var running = false

  func start(onLevel: @escaping @Sendable (Float) -> Void) throws {
    try AudioSession.start(.dictation)

    let hardware = engine.inputNode.outputFormat(forBus: 0)

    guard hardware.sampleRate > 0, hardware.channelCount > 0 else {
      AudioSession.end(.dictation)
      throw Failure(message: "Couldn't read audio from the microphone.")
    }

    guard
      let target = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 16_000, channels: 1, interleaved: false),
      let converter = AVAudioConverter(from: hardware, to: target)
    else {
      AudioSession.end(.dictation)
      throw Failure(message: "Couldn't set up the microphone format for Whisper.")
    }

    lock.withLock {
      samples = []
      running = true
    }

    do {
      try engine.inputNode.installAudioTap(onBus: 0, bufferSize: 2048, format: hardware) { [weak self] tapped, _ in
        guard let self else { return }

        let buffer = AVAudioPCMBuffer(copying: tapped)
        let level = Self.level(buffer)

        onLevel(level)

        guard let converted = Self.convert(buffer, with: converter, to: target),
          let data = converted.floatChannelData?[0]
        else { return }

        let count = Int(converted.frameLength)
        let chunk = UnsafeBufferPointer(start: data, count: count)

        lock.withLock {
          if running { samples.append(contentsOf: chunk) }
        }
      }

      engine.prepare()
      try engine.start()
    } catch {
      stopEngine()
      throw error
    }
  }

  func finish() -> [Float] {
    stopEngine()

    return lock.withLock {
      let recorded = samples

      samples = []

      return recorded
    }
  }

  func cancel() {
    _ = finish()
  }

  private func stopEngine() {
    let wasRunning = lock.withLock {
      let active = running

      running = false

      return active
    }

    guard wasRunning else { return }

    if engine.isRunning {
      engine.inputNode.removeTap(onBus: 0)
      engine.stop()
    }

    AudioSession.end(.dictation)
  }

  private static func level(_ buffer: AVAudioPCMBuffer) -> Float {
    guard let channel = buffer.floatChannelData?[0], buffer.frameLength > 0 else { return 0 }

    var sum: Float = 0

    for index in 0..<Int(buffer.frameLength) { sum += channel[index] * channel[index] }

    return min(1, sqrt(sum / Float(buffer.frameLength)) * 8)
  }

  private static func convert(
    _ buffer: AVAudioPCMBuffer, with converter: AVAudioConverter, to format: AVAudioFormat
  ) -> AVAudioPCMBuffer? {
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
