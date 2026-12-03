import SwiftUI
import VisorKit

@Observable
final class ReplyVoice {
  enum State {
    case idle, loading, playing
  }

  private(set) var reply: String?
  private(set) var failed: String?
  private var loading = false
  private let playback = ClipPlayback()
  @ObservationIgnored private var task: Task<Void, Never>?

  func state(of reply: String) -> State {
    guard self.reply == reply else { return .idle }

    if loading { return .loading }

    return playback.isPlaying ? .playing : .idle
  }

  func listen(_ text: String, in reply: String, client: VisorClient) {
    stop()
    self.reply = reply
    loading = true
    task = Task {
      defer { if !Task.isCancelled { loading = false } }

      do {
        let clip = try await client.speak(text)
        let audio = try await client.voiceClipAudio(clip.id)

        try Task.checkCancellation()
        try playback.load(audio)
        try await playback.toggle { audio }
      } catch {
        if !Task.isCancelled { failed = error.localizedDescription }
      }
    }
  }

  func stop() {
    task?.cancel()
    task = nil
    loading = false
    failed = nil
    reply = nil
    playback.pause()
  }
}

nonisolated struct ReplyListen {
  let voice: ReplyVoice
  let client: VisorClient
  let reply: String

  @MainActor var state: ReplyVoice.State { voice.state(of: reply) }

  @MainActor var failed: String? { voice.reply == reply ? voice.failed : nil }

  @MainActor func play(_ text: String) { voice.listen(text, in: reply, client: client) }

  @MainActor func toggle(_ text: String) {
    if state == .idle { play(text) } else { voice.stop() }
  }
}

extension EnvironmentValues {
  @Entry var replyListen: ReplyListen? = nil
}

extension ReplyVoice {
  func listening(to message: Message, on client: VisorClient?) -> ReplyListen? {
    guard let client, message.error != true else { return nil }

    return ReplyListen(voice: self, client: client, reply: message.id)
  }
}

struct ListenButton: View {
  @Environment(\.replyListen) private var listen
  let text: String

  var body: some View {
    if let listen {
      let state = listen.state

      HStack(spacing: 10) {
        Button {
          listen.toggle(text)
        } label: {
          HStack(spacing: 5) {
            if state == .loading {
              ProgressView().controlSize(.mini).tint(Palette.accent)
            } else {
              Image(systemName: state == .playing ? "stop.fill" : "speaker.wave.2")
            }

            Text(state == .idle ? "Listen" : "Stop")
          }
          .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .foregroundStyle(state == .idle ? Palette.muted : Palette.accent)
        .accessibilityLabel(state == .idle ? "Listen to this reply" : "Stop listening")

        if let failed = listen.failed {
          Text(failed).foregroundStyle(Palette.red).lineLimit(2)
        }
      }
      .font(.caption)
    }
  }
}
