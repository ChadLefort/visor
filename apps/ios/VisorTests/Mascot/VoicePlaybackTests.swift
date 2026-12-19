import AVFAudio
import Foundation
import Testing

@testable import Visor

// oxlint-disable-next-line visor/comments -- voice processing runs the mixer at 48 kHz stereo; AVSpeechSynthesizer writes 256-frame buffers
/// Renders the playback offline at 48 kHz stereo, what voice processing gives the mixer, and listens to a
/// 200 Hz to 2 kHz sweep at Piper's 22050 Hz in AVSpeechSynthesizer's 256-frame pieces.
@Suite(.timeLimit(.minutes(1)))
struct VoicePlaybackTests {
  private static let rate = 48_000.0
  private static let sweepSeconds = 3.0

  @Test func aReplyPlaysWholeAtItsOwnPitch() async throws {
    let (engine, playback) = try Self.offline()
    let playing = Task { try await playback.play(Self.sweep()) }
    let heard = try await Self.render(engine, untilQuietFor: 0.2)

    playback.hush()
    try await playing.value

    let left = heard[0]
    let first = try #require(left.firstIndex { abs($0) > 1e-3 })
    let last = try #require(left.lastIndex { abs($0) > 1e-3 })
    let sounding = left[first...last]
    let silentRun = sounding.split { abs($0) >= 1e-4 }.map(\.count).max() ?? 0
    let jump = zip(sounding, sounding.dropFirst()).map { abs($1 - $0) }.max() ?? 0

    #expect(abs(Double(sounding.count) / Self.rate - Self.sweepSeconds) < 0.01, "The voice played at the wrong speed")
    #expect(silentRun < Int(Self.rate / 1000), "The voice dropped out mid-reply")
    #expect(jump < 0.2, "The voice clicked")
    #expect(heard[1] == left, "Only one speaker played the voice")
  }

  @Test(arguments: [true, false]) func interruptingEndsTheReply(byHushing: Bool) async throws {
    let (engine, playback) = try Self.offline()
    let playing = Task { try await playback.play(Self.sweep()) }

    _ = try await Self.render(engine, soundingFor: 0.5)

    if byHushing { playback.hush() } else { playing.cancel() }

    try await playing.value

    let after = try Self.render(engine, seconds: 0.2)

    #expect(after[0].dropFirst(256).allSatisfy { $0 == 0 }, "The voice kept playing after it was hushed")
  }

  private static func offline() throws -> (AVAudioEngine, VoicePlayback) {
    let engine = AVAudioEngine()
    let format = try #require(AVAudioFormat(standardFormatWithSampleRate: rate, channels: 2))
    let playback = VoicePlayback()

    try engine.enableManualRenderingMode(.offline, format: format, maximumFrameCount: 256)
    try playback.connect(to: engine)
    try engine.start()

    return (engine, playback)
  }

  private static func sweep() throws -> [AVAudioPCMBuffer] {
    let piper = 22_050.0
    let format = try #require(AVAudioFormat(standardFormatWithSampleRate: piper, channels: 1))
    let total = Int(piper * sweepSeconds)

    return try stride(from: 0, to: total, by: 256).map { start in
      let count = min(256, total - start)
      let piece = try #require(AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(count)))
      let samples = try #require(piece.floatChannelData?[0])

      piece.frameLength = AVAudioFrameCount(count)

      for index in 0..<count {
        let time = Double(start + index) / piper

        samples[index] = Float(0.5 * sin(2 * .pi * (200 * time + 300 * time * time)))
      }

      return piece
    }
  }

  private static func render(_ engine: AVAudioEngine, seconds: Double) throws -> [[Float]] {
    var heard: [[Float]] = [[], []]

    for _ in 0..<Int(seconds * rate / 256) { try renderSlice(engine, into: &heard) }

    return heard
  }

  private static func renderSlice(_ engine: AVAudioEngine, into heard: inout [[Float]]) throws {
    let slice = try #require(AVAudioPCMBuffer(pcmFormat: engine.manualRenderingFormat, frameCapacity: 256))

    #expect(try engine.renderOffline(256, to: slice) == .success)

    let channels = try #require(slice.floatChannelData)

    for channel in 0..<2 {
      heard[channel] += UnsafeBufferPointer(start: channels[channel], count: Int(slice.frameLength))
    }
  }

  private static func render(
    _ engine: AVAudioEngine, untilQuietFor quiet: Double = .infinity, soundingFor sounding: Double = .infinity
  ) async throws -> [[Float]] {
    var heard: [[Float]] = [[], []]
    var started: Int?
    var quietSince = 0

    while heard[0].count < Int(10 * rate) {
      try renderSlice(engine, into: &heard)

      let loud = heard[0].suffix(256).contains { abs($0) > 1e-3 }

      guard let start = started ?? (loud ? heard[0].count - 256 : nil) else {
        try await Task.sleep(for: .milliseconds(1))

        continue
      }

      started = start
      quietSince = loud ? heard[0].count : quietSince

      if Double(heard[0].count - quietSince) / rate >= quiet || Double(heard[0].count - start) / rate >= sounding {
        return heard
      }
    }

    Issue.record("The voice never finished")

    return heard
  }
}
