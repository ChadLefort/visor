import AppKit
import SwiftUI
import VisorKit

extension View {
  func talkDrawer() -> some View { modifier(TalkDrawerRoom()) }
}

private struct TalkDrawerRoom: ViewModifier {
  @Environment(TalkPanel.self) private var talkPanel
  @Environment(DrawerWidths.self) private var drawers
  @Environment(\.accessibilityReduceMotion) private var still
  @State private var width: CGFloat = 0

  func body(content: Content) -> some View {
    let open = talkPanel.drawer != nil
    let takes = open && width - TalkDrawer.room >= drawers.leastWindow

    content
      .padding(.trailing, takes ? TalkDrawer.room : 0)
      .overlay(alignment: .trailing) { TalkDrawerHost() }
      .onGeometryChange(for: CGFloat.self, of: \.size.width) { width = $0 }
      .onChange(of: takes) {
        if !still { drawers.slide.glidePage(from: (takes ? TalkDrawer.room : -TalkDrawer.room) / 2) }
        if takes || open { drawers.talkTaken = takes ? TalkDrawer.room : 0 }
      }
  }
}

private struct TalkDrawerHost: View {
  @Environment(TalkPanel.self) private var talkPanel
  @Environment(DrawerWidths.self) private var drawers
  @Environment(\.accessibilityReduceMotion) private var still
  @State private var shown: MascotRequest?
  @State private var slidIn = false
  @State private var settled = false

  var body: some View {
    let open = talkPanel.drawer != nil

    ZStack(alignment: .trailing) {
      if let shown {
        LayerSlide(
          width: TalkDrawer.room, offsetX: still || slidIn ? 0 : TalkDrawer.room, opacity: still && !slidIn ? 0 : 1,
          animated: !still, interactive: slidIn, syncContent: true, onSettled: settle
        ) {
          TalkDrawer(request: shown, settled: settled)
            .padding(.top, Space.belowToolbar)
            .padding([.bottom, .trailing], TalkDrawer.inset)
        }
        .frame(width: TalkDrawer.room)
        .frame(maxHeight: .infinity)
        .allowsHitTesting(open)
        .accessibilityHidden(!open)
        .onAppear { slidIn = open }
      }
    }
    .frame(maxHeight: .infinity)
    .onChange(of: talkPanel.drawer, initial: true) { _, next in
      if let next {
        slidIn = shown != nil
        shown = next
      } else {
        slidIn = false
      }
    }
  }

  private func settle(_ open: Bool) {
    guard open == (talkPanel.drawer != nil) else { return }

    settled = open

    if !open {
      shown = nil
      drawers.talkTaken = 0
    }
  }
}

private struct TalkDrawer: View {
  let request: MascotRequest
  let settled: Bool
  @Environment(AppModel.self) private var app
  @AppStorage(VoiceSettings.handsFree) private var handsFree = VoiceSettings.defaultHandsFree
  @State private var model = MascotModel()
  @State private var turns: [Turn] = []
  @State private var typing = false
  @State private var draft = ""
  @State private var conversationHeight: CGFloat = 0
  @FocusState private var fieldFocused: Bool

  static let width: CGFloat = 640
  static let inset: CGFloat = 10
  static let room = width + inset
  private static let radius: CGFloat = 24
  private static let eye: CGFloat = 124

  var body: some View {
    VStack(spacing: 0) {
      header

      presence.frame(maxHeight: .infinity)

      if !quiet { transcript.layoutPriority(1) }

      footer
    }
    .animation(.smooth(duration: 0.35), value: quiet)
    .animation(.smooth(duration: 0.35), value: conversationHeight)
    .frame(width: Self.width)
    .frame(maxHeight: .infinity)
    .glassPanel(radius: Self.radius).focusSection()
    .accessibilityElement(children: .contain)
    .accessibilityLabel("Talk to Visor")
    // oxlint-disable-next-line visor/comments -- AVAudioEngine blocks the main thread while it starts and stops, so the microphone waits for the slide to end
    .onChange(of: settled, initial: true) { if settled { start() } }
    .onChange(of: request.ask) { model.summoned() }
    .onChange(of: handsFree) { start() }
    .onChange(of: model.phase) { _, phase in
      if phase == .speaking { turns.append(Turn(said: model.heard, reply: model.reply)) }
    }
    .onDisappear { model.stop() }
  }

  private func start() {
    typing = false
    model.start(app, handsFree: handsFree, opening: request.listening)
  }

  // MARK: Header and the eye

  private var header: some View {
    HStack(spacing: 10) {
      Text("Talk to Visor").font(.desk(.body, weight: .semibold)).foregroundStyle(Palette.text)

      Spacer()

      HStack(spacing: Space.xs) {
        Text("Hands-free").font(.desk(.note)).foregroundStyle(Palette.muted).accessibilityHidden(true)
        Toggle("Hands-free", isOn: $handsFree).toggleStyle(BoardSwitchStyle())
      }
      .help("Keep listening after each answer")

      Button {
        app.closeMascot()
      } label: {
        Image(systemName: "xmark")
          .font(.system(size: 12, weight: .semibold))
          .foregroundStyle(Palette.muted)
          .frame(width: ControlHeight.regular, height: ControlHeight.regular)
          .background(Palette.text.opacity(0.08), in: .circle)
          .contentShape(.circle)
      }
      .buttonStyle(.plain)
      .padding(.leading, Space.xs)
      .hint("Close")
    }
    .padding(.leading, 22)
    .padding(.trailing, 18)
    .padding(.top, Space.md)
  }

  private var presence: some View {
    VStack(spacing: 14) {
      Button {
        model.summoned()
      } label: {
        LiveEye(model: model, size: Self.eye)
      }
      .buttonStyle(.plain)
      .disabled(handsFree)
      .hint("Talk")

      Text(state.title).font(.desk(.heading, weight: .semibold)).foregroundStyle(Palette.text)

      Text(state.detail)
        .font(.desk(.note))
        .foregroundStyle(Palette.dim)
        .multilineTextAlignment(.center)

      if model.phase == .microphoneOff, let settings = VoiceEngine.MicrophoneOff.settings {
        Button("Open System Settings") { NSWorkspace.shared.open(settings) }
          .buttonStyle(TalkPillStyle(kind: .bordered))
      }
    }
    .padding(.horizontal, Space.xl)
    .padding(.top, 26)
    .padding(.bottom, 22)
    .animation(.smooth(duration: 0.25), value: model.phase)
  }

  private var state: (title: String, detail: String) {
    if typing { return ("Typing", "Return sends it to Visor.") }

    return switch model.phase {
    case .starting: ("Starting", "Getting the microphone ready.")
    case .ready: ("Ready", TalkHotKey.label.map { "Press \($0) or click the eye to talk." } ?? "Click the eye to talk.")
    case .listening: ("Listening", "Ask about your day, your runs, or tell Visor what to do.")
    case .thinking: ("Thinking", handsFree ? "Talk to cut in." : "One moment.")
    case .speaking:
      ("Speaking", handsFree ? "Talk anytime to cut in." : TalkHotKey.label.map { "\($0) to interrupt." } ?? "")
    case .resting: ("Paused", "Resume to keep talking, or type instead.")
    case .microphoneOff: ("Microphone off", VoiceEngine.MicrophoneOff().localizedDescription)
    case .failed(let message): ("Stopped listening", message)
    }
  }

  // MARK: The conversation

  private struct Turn: Identifiable {
    let id = UUID()
    let said: String
    let reply: String
  }

  private var transcript: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: Space.md) {
        ForEach(turns) { turn in
          if !turn.said.isEmpty { said(turn.said) }

          answer(turn.reply)
        }

        live

        if model.asks, model.phase == .ready, !handsFree, !typing { answering }
      }
      .padding(.horizontal, Space.xl)
      .padding(.vertical, 18)
      .frame(maxWidth: .infinity, alignment: .leading)
      .onGeometryChange(for: CGFloat.self, of: \.size.height) { conversationHeight = $0 }
    }
    .defaultScrollAnchor(.bottom)
    .scrollIndicators(.automatic)
    .scrollEdgeFades()
    .frame(maxHeight: conversationHeight)
    .overlay(alignment: .top) { hairline }
  }

  private var quiet: Bool {
    guard turns.isEmpty else { return false }

    return switch model.phase {
    case .listening: model.heard.isEmpty
    case .thinking: false
    default: true
    }
  }

  private var answering: some View {
    HStack(spacing: Space.xs) {
      Button("Answer") { model.summoned() }
        .buttonStyle(TalkPillStyle(kind: .prominent, height: ControlHeight.regular))
        .help(TalkHotKey.label.map { "Answer out loud (\($0))" } ?? "Answer out loud")

      if app.voiceChat != nil {
        Button("Open in Visor") { app.openVoiceChat() }
          .buttonStyle(TalkPillStyle(kind: .bordered, height: ControlHeight.regular))
          .help("Answer it in the voice chat")
      }
    }
    .padding(.leading, TalkRowMark.size + 12)
  }

  @ViewBuilder
  private var live: some View {
    switch model.phase {
    case .listening where !model.heard.isEmpty:
      said(model.heard).opacity(0.7)
    case .thinking:
      if !model.heard.isEmpty { said(model.heard) }

      HStack(spacing: 12) {
        TalkRowMark()
        LiveBars(model: model, color: Palette.dim, width: 4, spacing: 3, height: 14).fixedSize()
      }
      .accessibilityLabel("Thinking")
    default:
      EmptyView()
    }
  }

  private func said(_ text: String) -> some View {
    Text(text)
      .font(.desk(.body))
      .foregroundStyle(Palette.text)
      .lineSpacing(4)
      .textSelection(.enabled)
      .padding(.horizontal, Space.md)
      .padding(.vertical, 11)
      .background(Palette.accent.opacity(0.14), in: Self.bubble)
      .overlay { Self.bubble.strokeBorder(Palette.accent.opacity(0.22)) }
      .frame(maxWidth: 440, alignment: .trailing)
      .frame(maxWidth: .infinity, alignment: .trailing)
      .itemActions { copy(text) }
  }

  private static let bubble = UnevenRoundedRectangle(
    topLeadingRadius: 18, bottomLeadingRadius: 18, bottomTrailingRadius: 6, topTrailingRadius: 18)

  private func answer(_ text: String) -> some View {
    HStack(alignment: .top, spacing: 12) {
      TalkRowMark()

      Text(text)
        .font(.desk(.body))
        .foregroundStyle(Palette.text)
        .lineSpacing(6)
        .textSelection(.enabled)
        .padding(.top, 2)
        .frame(maxWidth: .infinity, alignment: .leading)
    }
    .itemActions {
      copy(text)

      if app.voiceChat != nil { Button("Open voice chat", systemImage: "bubble.left") { app.openVoiceChat() } }
    }
  }

  private func copy(_ text: String) -> some View {
    Button("Copy", systemImage: "doc.on.doc") { Clipboard.copy(text) }
  }

  // MARK: Bars and controls

  private var footer: some View {
    VStack(spacing: 14) {
      Group {
        if typing {
          field
        } else {
          LiveBars(model: model, color: model.phase.barColor, width: 8.4, spacing: 6.3, height: 42)
        }
      }
      .frame(height: 46)
      .transition(.opacity)

      HStack(spacing: 10) {
        MicrophoneButton(phase: model.phase) { start() }

        Spacer()

        if !typing {
          Button(paused ? "Resume" : "Pause") { paused ? start() : model.rest() }
            .help(paused ? "Listen again" : "Stop listening for now")
            .disabled(model.phase == .microphoneOff)
        }

        Button(typing ? "Speak" : "Type") { typing ? start() : startTyping() }
          .help(typing ? "Talk instead" : "Type instead")

        Button("End") { app.closeMascot() }
          .buttonStyle(TalkPillStyle(kind: .end))
          .help("End the voice chat")
      }
      .buttonStyle(TalkPillStyle())
    }
    .padding(.horizontal, 22)
    .padding(.top, Space.md)
    .padding(.bottom, Space.lg)
    .overlay(alignment: .top) { hairline }
    .animation(.smooth(duration: 0.25), value: typing)
  }

  private var field: some View {
    HStack(spacing: Space.sm) {
      TextField("Ask Visor anything", text: $draft)
        .boardField()
        .focused($fieldFocused)
        .onSubmit(send)

      Button("Send") { send() }
        .buttonStyle(TalkPillStyle(kind: .prominent))
        .keyboardShortcut(.defaultAction)
        .disabled(draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
    }
  }

  private var hairline: some View {
    Rectangle().fill(Palette.text.opacity(0.06)).frame(height: 1)
  }

  private var paused: Bool {
    switch model.phase {
    case .resting, .failed: true
    default: false
    }
  }

  private func startTyping() {
    model.rest()
    typing = true
    fieldFocused = true
  }

  private func send() {
    let text = draft.trimmingCharacters(in: .whitespacesAndNewlines)

    guard !text.isEmpty else { return }

    draft = ""
    typing = false
    model.ask(text)
  }
}

private struct LiveEye: View {
  let model: MascotModel
  let size: CGFloat

  var body: some View { TalkEye(phase: model.phase, levels: model.levels, size: size) }
}

private struct LiveBars: View {
  let model: MascotModel
  let color: Color
  let width: CGFloat
  let spacing: CGFloat
  let height: CGFloat

  var body: some View {
    Bars(
      levels: model.talkLevels, color: color, dashed: model.phase == .thinking, width: width, spacing: spacing,
      height: height)
  }
}

private struct MicrophoneButton: View {
  let phase: MascotModel.Phase
  let chose: () -> Void
  @State private var name = ""
  @State private var choosing = false

  var body: some View {
    Button {
      choosing.toggle()
    } label: {
      HStack(spacing: Space.xs) {
        Image(systemName: "mic").font(.system(size: 14)).foregroundStyle(Palette.muted)
        Text(name).lineLimit(1)
        Image(systemName: "chevron.down").font(.system(size: 10, weight: .medium)).foregroundStyle(Palette.dim)
      }
    }
    .buttonStyle(TalkPillStyle(kind: .bordered))
    .help("Choose the microphone")
    .anchoredPopover(isPresented: $choosing, arrowEdge: .top) {
      MicrophonePicker {
        name = Microphones.current
        chose()
      }
    }
    .task(id: phase) { name = await Task.detached { Microphones.current }.value }
  }
}

private struct MicrophonePicker: View {
  let chose: () -> Void
  @Environment(\.dismiss) private var dismiss
  @State private var chosen = Microphones.chosen
  @State private var keyed: Int?
  @State private var choices: [(uid: String?, name: String)] =
    [(nil, "System default")] + Microphones.all.map { ($0.id, $0.name) }

  var body: some View {
    PopoverPanel {
      PopoverHeading("Microphone")

      ForEach(choices.indices, id: \.self) { index in
        PopoverRow(
          choices[index].name, selected: chosen == choices[index].uid, highlighted: keyed == index
        ) {
          choose(index)
        } lead: {
          Image(systemName: "mic").foregroundStyle(Palette.muted)
        }
      }
    }
    .popoverKeys(Array(choices.indices), highlighted: $keyed) { choose($0) }
  }

  private func choose(_ index: Int) {
    Microphones.chosen = choices[index].uid
    chosen = choices[index].uid
    chose()
    dismiss()
  }
}
