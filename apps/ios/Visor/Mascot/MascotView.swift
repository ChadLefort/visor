import SwiftUI
import VisorKit

struct MascotView: View {
  @Environment(AppModel.self) private var app
  @State private var model = MascotModel()
  @State private var eye = MascotEye()
  @State private var holding = false
  @Environment(\.openURL) private var openURL
  @AppStorage(VoiceSettings.handsFree) private var handsFree = VoiceSettings.defaultHandsFree
  @Environment(\.scenePhase) private var scenePhase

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

      MascotMark(look: eye.look).frame(width: 190)
        .animation(.easeInOut(duration: 0.6), value: model.phase)
        .task(id: model.phase) {
          switch model.phase {
          case .listening, .speaking: await eye.wander(scanning: false)
          case .thinking: await eye.wander(scanning: true)
          case .starting, .ready, .failed, .microphoneOff, .resting: eye.look(0, 0)
          }
        }

      Bars(levels: model.levels, color: barColor, dashed: model.phase == .thinking)
        .frame(height: 40)
        .padding(.top, 32)

      VStack(spacing: 14) {
        switch model.phase {
        case .ready where model.unsaid != nil, .listening where model.heard.isEmpty && model.unsaid != nil:
          Text(model.unsaid ?? "").font(.title3.weight(.medium)).foregroundStyle(Palette.text)
        case .starting:
          Text("One moment").font(.title3).foregroundStyle(Palette.muted)
        case .ready:
          Text("Hold the button and talk").font(.title3).foregroundStyle(Palette.muted)
        case .listening:
          let heard = Text(model.heard.isEmpty ? "Listening" : model.heard)
          let cursor = Text(" |").foregroundStyle(Palette.accent)

          Text("\(heard)\(cursor)")
            .font(.title2.weight(.semibold))
            .foregroundStyle(model.heard.isEmpty ? Palette.muted : Palette.text)
        case .thinking:
          Text(model.heard).font(.title3).foregroundStyle(Palette.muted)
          Label("Thinking", systemImage: "circle.dotted").foregroundStyle(Palette.muted).symbolEffect(.rotate)
        case .speaking:
          Text(model.reply).font(.title3.weight(.medium)).foregroundStyle(Palette.text)
        case .failed(let message):
          Text(message).font(.body).foregroundStyle(Palette.muted)
        case .microphoneOff:
          Text(VoiceSession.MicrophoneOff().localizedDescription).font(.body).foregroundStyle(Palette.muted)

          if let settings = VoiceSession.MicrophoneOff.settings {
            Button("Open Settings") { openURL(settings) }.buttonStyle(.glass)
          }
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
          case .starting:
            note("Starting the mic")
          case .listening:
            note("Just talk. A pause sends it.")
          case .thinking:
            note("Talk to cut in")
          case .speaking:
            note("Talk anytime to cut in")
          case .ready, .resting, .failed, .microphoneOff:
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
        .segmentedTabs(handsFree)
        .frame(maxWidth: 260)
      }
      .padding(.bottom, 32)
    }
    .screenBackground()
    .accessibilityAddTraits(.isModal)
    .sensoryFeedback(.start, trigger: model.phase == .listening)
    .task {
      // The keyboard belongs to the screen under the mascot, which an overlay doesn't take it from.
      UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
      model.start(app, handsFree: handsFree, opening: app.mascot?.listening ?? .waiting)
    }
    .onChange(of: app.mascot?.listening == .whileHeld) { _, held in if !held { model.release() } }
    .onChange(of: app.mascot?.ask) { _, ask in if ask != nil { model.summoned() } }
    .onChange(of: handsFree) { _, handsFree in model.start(app, handsFree: handsFree) }
    .onChange(of: scenePhase) { _, phase in if phase == .background { model.rest() } }
    .onDisappear { model.stop() }
  }

  private var holdable: Bool {
    switch model.phase {
    case .starting, .ready, .listening, .thinking, .speaking: true
    case .resting, .failed, .microphoneOff: false
    }
  }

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

  private var held: Bool { holding || app.mascot?.listening == .whileHeld }

  private func note(_ text: String) -> some View {
    Text(text).font(.footnote).foregroundStyle(Palette.dim)
  }

  private var barColor: Color {
    switch model.phase {
    case .listening: Palette.text
    case .speaking: Palette.accent
    case .starting, .ready, .thinking, .resting, .failed, .microphoneOff: Palette.muted
    }
  }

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
    app.closeMascot()
  }
}
