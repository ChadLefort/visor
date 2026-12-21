import AVFAudio
import Foundation

// oxlint-disable-next-line visor/comments -- AVAudioPlayerNode plays buffers in another rate at the wrong speed and gaps between scheduled pieces
/// Visor's voice in the engine it shares with the mic. A reply plays as one buffer, converted once into the
/// player's own format: buffers converted to another rate play at the wrong speed, and a clip handed over a
/// piece at a time leaves a gap after each piece while the next is scheduled.
nonisolated final class VoicePlayback: @unchecked Sendable {
  struct Unplayable: Error {}

  private let player = AVAudioPlayerNode()
  private let lock = NSLock()
  private var replies = 0
  private var playing: (reply: Int, done: CheckedContinuation<Void, Never>)?

  var isConnected: Bool { player.engine != nil }

  func connect(to engine: AVAudioEngine) throws {
    if player.engine == nil { engine.attach(player) }

    guard
      let format = AVAudioFormat(
        standardFormatWithSampleRate: engine.mainMixerNode.outputFormat(forBus: 0).sampleRate, channels: 1)
    else { throw Unplayable() }

    try engine.connectNode(player, to: engine.mainMixerNode, format: format)
  }

  func play(_ pieces: [AVAudioPCMBuffer]) async throws {
    let clip = try Self.convert(try Self.joined(pieces), to: player.outputFormat(forBus: 0))

    try player.playAudio()

    await withTaskCancellationHandler {
      await withCheckedContinuation { (done: CheckedContinuation<Void, Never>) in
        let (reply, replaced) = lock.withLock {
          let replaced = playing?.done

          replies += 1
          playing = (replies, done)

          return (replies, replaced)
        }

        replaced?.resume()
        player.scheduleBuffer(clip, completionCallbackType: .dataPlayedBack) { [weak self] _ in self?.end(reply) }

        if Task.isCancelled { hush() }
      }
    } onCancel: {
      hush()
    }
  }

  // oxlint-disable-next-line visor/comments -- AVAudioPlayerNode.stop can drop scheduled buffers' completion handlers
  // A stopped player can drop its buffers' completions without calling them, so hushing ends the reply itself.
  func hush() {
    player.stop()
    end(nil)
  }

  private func end(_ reply: Int?) {
    let done = lock.withLock { () -> CheckedContinuation<Void, Never>? in
      guard let current = playing, reply == nil || reply == current.reply else { return nil }

      playing = nil

      return current.done
    }

    done?.resume()
  }

  private static func joined(_ pieces: [AVAudioPCMBuffer]) throws -> AVAudioPCMBuffer {
    guard let format = pieces.first?.format else { throw Unplayable() }

    if pieces.count == 1 { return pieces[0] }

    let frameBytes = Int(format.streamDescription.pointee.mBytesPerFrame)

    guard
      pieces.allSatisfy({ $0.format == format }),
      let whole = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: pieces.reduce(0) { $0 + $1.frameLength })
    else { throw Unplayable() }

    let into = UnsafeMutableAudioBufferListPointer(whole.mutableAudioBufferList)

    for piece in pieces {
      let from = UnsafeMutableAudioBufferListPointer(piece.mutableAudioBufferList)

      for (source, target) in zip(from, into) {
        guard let source = source.mData, let target = target.mData else { throw Unplayable() }

        (target + Int(whole.frameLength) * frameBytes).copyMemory(
          from: source, byteCount: Int(piece.frameLength) * frameBytes)
      }

      whole.frameLength += piece.frameLength
    }

    return whole
  }

  private static func convert(_ clip: AVAudioPCMBuffer, to format: AVAudioFormat) throws -> AVAudioPCMBuffer {
    guard clip.format != format else { return clip }

    let frames = (Double(clip.frameLength) * format.sampleRate / clip.format.sampleRate).rounded(.up)

    guard
      let converter = AVAudioConverter(from: clip.format, to: format),
      let output = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(frames) + 64)
    else { throw Unplayable() }

    var given = false
    var error: NSError?

    // oxlint-disable-next-line visor/comments -- AVAudioConverter holds back resampler samples until the stream ends
    // Ending the stream flushes the last few milliseconds the resampler holds back for the next input.
    let status = converter.convert(to: output, error: &error) { _, state in
      state.pointee = given ? .endOfStream : .haveData
      defer { given = true }

      return given ? nil : clip
    }

    if let error { throw error }

    guard status != .error, output.frameLength > 0 else { throw Unplayable() }

    return output
  }
}
