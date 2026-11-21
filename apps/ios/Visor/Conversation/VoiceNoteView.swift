import AVFoundation
import SwiftUI
import VisorKit

/// A recording sent from the app or Discord, or a note Visor said: its player with its words under it.
struct VoiceNoteView: View {
  let note: VoiceNote

  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      VoicePlayer(clip: note.clip)

      if !note.words.isEmpty {
        Text(note.words).font(.callout).foregroundStyle(Palette.muted).lineSpacing(4).textSelection(.enabled)
      }
    }
  }
}

/// Audio's playback, a voice note's or an attached file's, which another stops as it starts, so two
/// never talk over each other.
@MainActor
@Observable
final class ClipPlayback: NSObject, AVAudioPlayerDelegate {
  private static weak var playing: ClipPlayback?

  var isPlaying = false
  var position: Double = 0
  private(set) var duration: Double = 0
  private var player: AVAudioPlayer?
  private var ticker: Task<Void, Never>?

  func load(_ data: Data) throws {
    player = try AVAudioPlayer(data: data)
    player?.delegate = self
    duration = player?.duration ?? 0
  }

  func toggle(_ audio: () async throws -> Data) async throws {
    if isPlaying { return pause() }

    if player == nil { try load(try await audio()) }

    if Self.playing !== self { Self.playing?.pause() }

    try AVAudioSession.sharedInstance().setCategory(.playback, mode: .spokenAudio)
    try AVAudioSession.sharedInstance().setActive(true)
    player?.currentTime = position
    player?.play()
    Self.playing = self
    isPlaying = true
    ticker = Task { [weak self] in
      while !Task.isCancelled, let self, let player = self.player, player.isPlaying {
        self.position = player.currentTime
        try? await Task.sleep(for: .milliseconds(100))
      }
    }
  }

  func pause() {
    player?.pause()
    ticker?.cancel()
    isPlaying = false
  }

  func seek(_ seconds: Double) {
    position = min(max(seconds, 0), duration > 0 ? duration : seconds)
    player?.currentTime = position
  }

  nonisolated func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
    Task { @MainActor in
      self.ticker?.cancel()
      self.isPlaying = false
      self.position = 0
    }
  }
}

/// Play, the clip's waveform with the played part brighter, and its time; dragging the bars seeks.
struct VoicePlayer: View {
  @Environment(AppModel.self) private var app
  let clip: String
  @State private var loaded: VoiceClip?
  @State private var failed: String?
  @State private var playback = ClipPlayback()

  private static let bars = 40

  var body: some View {
    HStack(spacing: 12) {
      Button {
        Task { await toggle() }
      } label: {
        Image(systemName: playback.isPlaying ? "pause.fill" : "play.fill")
          .font(.system(size: 15, weight: .bold))
          .foregroundStyle(Palette.onAccent)
          .frame(width: 34, height: 34)
          .background(Palette.accent, in: .circle)
      }
      .buttonStyle(.plain)
      .disabled(loaded == nil)
      .accessibilityLabel(playback.isPlaying ? "Pause the voice message" : "Play the voice message")

      wave

      Text(clock(playback.isPlaying || playback.position > 0 ? playback.position : loaded?.seconds ?? 0))
        .font(.mono(12))
        .monospacedDigit()
        .foregroundStyle(Palette.muted)
        .frame(minWidth: 34, alignment: .trailing)
    }
    .padding(.leading, 6)
    .padding(.trailing, 14)
    .padding(.vertical, 6)
    .frame(maxWidth: 380)
    .background(Palette.panelDark, in: .capsule)
    .overlay(Capsule().stroke(Palette.borderSubtle))
    .overlay(alignment: .bottomLeading) {
      if let failed { Text(failed).font(.caption).foregroundStyle(Palette.red).offset(y: 20) }
    }
    .onDisappear { playback.pause() }
    .task(id: clip) {
      guard loaded == nil, let client = app.client else { return }

      do {
        loaded = try await client.get(VoiceClip.path(clip))
      } catch {
        failed = "The voice message didn't load."
      }
    }
  }

  private var wave: some View {
    let heights = loaded?.bars(Self.bars) ?? Array(repeating: 0.2, count: Self.bars)
    let played = (loaded?.seconds ?? 0) > 0 ? min(1, playback.position / (loaded?.seconds ?? 1)) : 0

    return GeometryReader { geometry in
      HStack(alignment: .center, spacing: 2) {
        ForEach(Array(heights.enumerated()), id: \.offset) { index, height in
          Capsule()
            .fill(Double(index) / Double(Self.bars) < played ? Palette.text : Palette.dim)
            .frame(height: max(3, geometry.size.height * height))
            .frame(maxWidth: .infinity)
        }
      }
      .frame(maxHeight: .infinity)
      .contentShape(.rect)
      .gesture(
        DragGesture(minimumDistance: 0).onChanged { drag in
          guard let seconds = loaded?.seconds else { return }

          playback.seek(min(max(drag.location.x / geometry.size.width, 0), 1) * seconds)
        }
      )
    }
    .frame(height: 28)
    .accessibilityHidden(true)
  }

  private func toggle() async {
    guard let client = app.client else { return }

    do {
      try await playback.toggle { try await client.download(VoiceClip.path(clip) + "/audio") }
      failed = nil
    } catch {
      failed = "The voice message didn't play."
    }
  }

}

/// Seconds as a player shows them, like 0:08.
func clock(_ seconds: Double) -> String {
  let whole = max(0, Int(seconds.rounded()))

  return "\(whole / 60):" + String(format: "%02d", whole % 60)
}
