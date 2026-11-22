import SwiftUI
import VisorKit

/// Sentinel full screen: the mark in a ring, the bars, what was heard and what it's doing, in the
/// frame's phases.
struct SentinelView: View {
  @Environment(AppModel.self) private var app
  @State private var model = SentinelModel()
  @State private var eye = SentinelEye()
  @State private var holding = false
  @AppStorage(AppPreferences.handsFree) private var handsFree = false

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

      // Sentinel with the same glow as on Home, rather than a ring around it.
      SentinelMark(look: eye.look).frame(width: 190)
        .animation(.easeInOut(duration: 0.6), value: model.phase)
        // It looks around while the owner talks and while it replies, and scans while it thinks.
        .task(id: model.phase) {
          switch model.phase {
          case .listening, .speaking: await eye.wander(scanning: false)
          case .thinking: await eye.wander(scanning: true)
          case .ready, .failed, .resting: eye.look(0, 0)
          }
        }

      Bars(levels: model.levels, color: barColor, dashed: model.phase == .thinking)
        .frame(height: 40)
        .padding(.top, 32)

      VStack(spacing: 14) {
        switch model.phase {
        case .ready:
          Text("Hold the button and talk").font(.title3).foregroundStyle(Palette.muted)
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
        case .resting:
          Text(model.reply.isEmpty ? "Tap to talk" : model.reply).font(.title3).foregroundStyle(Palette.muted)
        }
      }
      .multilineTextAlignment(.center)
      .lineLimit(6)
      .padding(.horizontal, 28)
      .padding(.top, 32)
      .frame(maxWidth: .infinity)

      Spacer()

      VStack(spacing: 16) {
        if !handsFree, holdable {
          holdButton
          note(
            model.phase != .listening
              ? "Hold to talk, and to cut in" : model.pauseEnds ? "A pause sends it" : "Let go to send")
        } else {
          switch model.phase {
          case .listening:
            note("Just talk. A pause sends it.")
          case .thinking:
            note("Talk to cut in")
          case .speaking:
            note("Talk anytime to cut in")
          case .ready, .resting, .failed:
            Button {
              model.start(app, handsFree: handsFree)
            } label: {
              Label("Talk", systemImage: "mic.fill").fontWeight(.semibold).padding(.horizontal, 16).padding(
                .vertical, 6)
            }
            .buttonStyle(.glassProminent)
            .foregroundStyle(Palette.onAccent)
          }
        }

        Picker("Listening", selection: $handsFree) {
          Text("Hold to talk").tag(false)
          Text("Hands-free").tag(true)
        }
        .pickerStyle(.segmented)
        .frame(maxWidth: 260)
      }
      .padding(.bottom, 32)
    }
    .screenBackground()
    .sensoryFeedback(.start, trigger: model.phase == .listening)
    // The Action button counts its presses here, so each one is taken by resetting it. Held from the
    // button beside the tabs, it listens until that's let go.
    .task {
      model.start(
        app, handsFree: handsFree,
        opening: app.sentinelHeld ? .whileHeld : app.sentinelCalled > 0 ? .untilPause : .waiting)
      app.sentinelCalled = 0
    }
    .onChange(of: app.sentinelHeld) { _, held in if !held { model.release() } }
    .onChange(of: app.sentinelCalled) { _, called in
      guard called > 0 else { return }

      app.sentinelCalled = 0
      model.summoned()
    }
    .onChange(of: handsFree) { _, handsFree in model.start(app, handsFree: handsFree) }
    .onDisappear { model.stop() }
  }

  // The button shows while the held mic is on: everything but resting and a failure.
  private var holdable: Bool {
    switch model.phase {
    case .ready, .listening, .thinking, .speaking: true
    case .resting, .failed: false
    }
  }

  // Down starts listening and up sends; holding it while Visor answers cuts it off.
  private var holdButton: some View {
    Image(systemName: "mic.fill")
      .font(.system(size: 30, weight: .semibold))
      .foregroundStyle(held ? Palette.onAccent : Palette.accent)
      .frame(width: 88, height: 88)
      .background(held ? Palette.accent : Palette.accentSoft, in: .circle)
      .scaleEffect(held ? 1.08 : 1)
      .animation(.snappy, value: held)
      .contentShape(.circle)
      .gesture(
        DragGesture(minimumDistance: 0)
          .onChanged { _ in
            guard !holding else { return }

            holding = true
            model.press()
          }
          .onEnded { _ in
            holding = false
            model.release()
          }
      )
      .sensoryFeedback(.impact(weight: .medium), trigger: holding)
      .accessibilityElement()
      .accessibilityLabel("Hold to talk")
      .accessibilityAddTraits(.isButton)
  }

  // This button, or Sentinel's beside the tabs that opened it.
  private var held: Bool { holding || app.sentinelHeld }

  private func note(_ text: String) -> some View {
    Text(text).font(.footnote).foregroundStyle(Palette.dim)
  }

  private var barColor: Color {
    let phase: VoiceActivityAttributes.Phase =
      switch model.phase {
      case .listening: .listening
      case .thinking: .thinking
      case .speaking: .speaking
      case .ready, .resting, .failed: .done
      }

    return SurfaceColors.theme(phase.role)
  }

  /// The latest voice chat, where the answers land.
  private var voiceChat: Ticket? {
    app.dashboard?.chats?.filter { $0.origin == "voice" }.max { $0.updated < $1.updated }
  }

  private func openChat() {
    guard let chat = voiceChat else { return }

    close()
    app.show([.conversation(chat.key)])
  }

  private func close() {
    model.stop()
    app.sentinelHeld = false
    app.sentinelOpen = false
  }
}
