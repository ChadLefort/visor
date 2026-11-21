import SwiftUI
import VisorKit

/// Sentinel full screen: the mark in a ring, the bars, what was heard and what it's doing, in the
/// frame's phases.
struct SentinelView: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  @State private var model = SentinelModel()
  @State private var eye = SentinelEye()

  var body: some View {
    VStack(spacing: 0) {
      HStack {
        Button("Close", systemImage: "xmark") { close() }
          .labelStyle(.iconOnly)
          .frame(width: 44, height: 44)
          .glassEffect(Palette.glass.interactive(), in: .circle)

        Spacer()

        Text("Today's voice chat").font(.subheadline).foregroundStyle(Palette.muted)

        Spacer()

        Button("Open the voice chat", systemImage: "bubble.left") { openChat() }
          .labelStyle(.iconOnly)
          .frame(width: 44, height: 44)
          .glassEffect(Palette.glass.interactive(), in: .circle)
          .disabled(voiceChat == nil)
      }
      .foregroundStyle(Palette.text)
      .padding(.horizontal, 20)
      .padding(.top, 12)

      Spacer(minLength: 40)

      ZStack {
        Circle().fill(ringColor).frame(width: 256, height: 256)
        SentinelMark(look: eye.look).frame(width: 168)
      }
      .animation(.easeInOut(duration: 0.6), value: model.phase)
      // It looks around while the owner talks and while it replies, and scans while it thinks.
      .task(id: model.phase) {
        switch model.phase {
        case .listening, .speaking: await eye.wander(scanning: false)
        case .thinking: await eye.wander(scanning: true)
        case .failed: eye.look(0, 0)
        }
      }

      Bars(levels: model.levels, color: barColor, dashed: model.phase == .thinking)
        .frame(height: 40)
        .padding(.top, 32)

      VStack(spacing: 14) {
        switch model.phase {
        case .listening:
          (Text(model.heard.isEmpty ? "Listening" : model.heard) + Text(" |").foregroundStyle(Palette.accent))
            .font(.title2.weight(.semibold))
            .foregroundStyle(model.heard.isEmpty ? Palette.muted : Palette.text)
        case .thinking:
          Text(model.heard).font(.title3).foregroundStyle(Palette.muted)
          Label("Thinking", systemImage: "circle.dotted").foregroundStyle(Palette.muted).symbolEffect(.rotate)
        case .speaking:
          Text(model.reply).font(.title3.weight(.medium)).foregroundStyle(Palette.text)
        case .failed(let message):
          Text(message).font(.body).foregroundStyle(Palette.muted)
        }
      }
      .multilineTextAlignment(.center)
      .lineLimit(6)
      .padding(.horizontal, 28)
      .padding(.top, 32)
      .frame(maxWidth: .infinity)

      Spacer()

      VStack(spacing: 12) {
        switch model.phase {
        case .listening:
          Button {
            model.doneTalking()
          } label: {
            Label("Done talking", systemImage: "stop.fill").fontWeight(.semibold).padding(.horizontal, 12).padding(
              .vertical, 6)
          }
          .buttonStyle(.glassProminent)
          .foregroundStyle(Palette.onAccent)
          note("Stops on its own when you pause")
        case .thinking:
          Button {
            close()
          } label: {
            Text("Stop").fontWeight(.semibold).padding(.horizontal, 16).padding(.vertical, 6)
          }
          .buttonStyle(.glass)
          note("Close and the answer still lands in the chat")
        case .speaking:
          Button {
            model.start(app)
          } label: {
            Label("Talk again", systemImage: "mic.fill").fontWeight(.semibold).padding(.horizontal, 12).padding(
              .vertical, 6)
          }
          .buttonStyle(.glass)
          note("A question keeps the mic open for your answer")
        case .failed:
          Button {
            model.start(app)
          } label: {
            Label("Try again", systemImage: "mic.fill").fontWeight(.semibold).padding(.horizontal, 12).padding(
              .vertical, 6)
          }
          .buttonStyle(.glassProminent)
          .foregroundStyle(Palette.onAccent)
        }
      }
      .padding(.bottom, 32)
    }
    .background(Palette.bg)
    .sensoryFeedback(.start, trigger: model.phase == .listening)
    .task { model.start(app) }
    .onDisappear { model.stop() }
  }

  private func note(_ text: String) -> some View {
    Text(text).font(.footnote).foregroundStyle(Palette.dim)
  }

  private var ringColor: Color {
    switch model.phase {
    case .speaking: Palette.accent.opacity(0.22)
    case .listening: Palette.accent.opacity(0.12)
    default: Palette.accent.opacity(0.07)
    }
  }

  private var barColor: Color { model.phase == .speaking ? Palette.accent : Palette.muted }

  /// Today's voice chat, where the answers land.
  private var voiceChat: Ticket? {
    app.dashboard?.chats?.filter { $0.origin == "voice" }.max { $0.updated < $1.updated }
  }

  private func openChat() {
    guard let chat = voiceChat else { return }

    close()
    app.path = [.conversation(chat.key)]
  }

  private func close() {
    model.stop()
    dismiss()
  }
}

/// The level bars under the mark; dashes while Visor thinks.
struct Bars: View {
  let levels: [Float]
  let color: Color
  var dashed = false

  var body: some View {
    HStack(spacing: 6) {
      ForEach(Array(levels.enumerated()), id: \.offset) { _, level in
        RoundedRectangle(cornerRadius: 1.5)
          .fill(color)
          .frame(width: 8, height: dashed ? 5 : max(6, CGFloat(level) * 40))
      }
    }
    .animation(.easeOut(duration: 0.12), value: levels)
    .accessibilityHidden(true)
  }
}
