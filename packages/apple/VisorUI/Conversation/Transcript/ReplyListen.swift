import SwiftUI
import VisorKit

@Observable
final class ReplyVoice {
  enum State {
    case idle, loading, playing
  }

  let chat: String
  private(set) var choice: Bool?
  private(set) var reply: String?
  private(set) var failed: String?
  private(set) var speaking = false
  private var loading = false
  private let playback = ClipPlayback()
  @ObservationIgnored private var task: Task<Void, Never>?

  init(chat: String) {
    self.chat = chat
    choice = Self.choices[chat]
  }

  private static let choicesKey = "chatVoices"

  private static var choices: [String: Bool] {
    UserDefaults.standard.dictionary(forKey: Self.choicesKey) as? [String: Bool] ?? [:]
  }

  func choose(_ on: Bool) {
    var all = Self.choices

    all[chat] = on
    UserDefaults.standard.set(all, forKey: Self.choicesKey)
    choice = on

    if !on { stop() }
  }

  func speaks(_ on: Bool) {
    if speaking != on { speaking = on }
  }

  func state(of reply: String) -> State {
    guard self.reply == reply else { return .idle }

    if loading { return .loading }

    return playback.isPlaying ? .playing : .idle
  }

  func listen(_ text: String, in reply: String, as voice: String? = nil, client: VisorClient) {
    stop()
    self.reply = reply
    loading = true
    task = Task {
      defer { if !Task.isCancelled { loading = false } }

      do {
        let clip = try await client.speak(text, as: voice)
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

nonisolated struct ReplyListen: Equatable {
  let voice: ReplyVoice
  let client: VisorClient
  let reply: String

  static func == (left: Self, right: Self) -> Bool {
    left.voice === right.voice && left.client === right.client && left.reply == right.reply
  }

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
  func listening(to reply: String, on client: VisorClient?) -> ReplyListen? {
    client.map { ReplyListen(voice: self, client: $0, reply: reply) }
  }
}

struct ChatVoiceSwitch {
  let on: Bool
  let toggle: () -> Void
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
              LoadingRing(size: .mini)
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
      .font(ChatFont.caption)
    }
  }
}
