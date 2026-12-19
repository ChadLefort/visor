import AppKit
import SwiftUI
import VisorKit

extension View {
  func talkDrawer() -> some View { modifier(TalkDrawerRoom()) }
}

private struct TalkDrawerRoom: ViewModifier {
  @Environment(\.accessibilityReduceMotion) private var still
  @State private var width: CGFloat = 0

  func body(content: Content) -> some View {
    let room = TalkDrawer.width + TalkDrawer.inset
    let takes = TalkPanel.shared.drawer != nil && width - room >= DrawerWidths.shared.leastWindow

    content
      .padding(.trailing, takes ? room : 0)
      .animation(still ? nil : DeskMotion.panel, value: takes)
      .overlay(alignment: .trailing) { TalkDrawerHost() }
      .onGeometryChange(for: CGFloat.self) {
        $0.size.width
      } action: {
        width = $0
      }
  }
}

private struct TalkDrawerHost: View {
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  var body: some View {
    let request = TalkPanel.shared.drawer

    ZStack(alignment: .trailing) {
      if let request {
        TalkDrawer(request: request)
          .transition(DeskMotion.sheet(from: .trailing, still: reduceMotion))
      }
    }
    .padding(.top, TalkDrawer.belowToolbar)
    .padding([.bottom, .trailing], TalkDrawer.inset)
    .frame(maxHeight: .infinity)
    .animation(DeskMotion.fade, value: request == nil)
  }
}

private struct TalkDrawer: View {
  let request: MascotRequest
  @Environment(AppModel.self) private var app
  @AppStorage(VoiceSettings.handsFree) private var handsFree = VoiceSettings.defaultHandsFree
  @State private var model = MascotModel()
  @State private var turns: [Turn] = []
  @State private var typing = false
  @State private var draft = ""
  @State private var choosingMicrophone = false
  @State private var conversationHeight: CGFloat = 0
  @FocusState private var fieldFocused: Bool

  static let width: CGFloat = 640
  static let inset: CGFloat = 10
  // oxlint-disable-next-line visor/comments -- AppKit unified toolbar is 52 pt tall
  /// AppKit's unified toolbar is 52 pt.
  static let belowToolbar: CGFloat = 22
  private static let radius: CGFloat = 24
  private static let eye: CGFloat = 125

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
    .glassPanel(radius: Self.radius, tint: 0.88).focusSection()
    .accessibilityElement(children: .contain)
    .accessibilityLabel("Talk to Visor")
    .task {
      start()

      #if DEBUG
        if TalkPanel.openingForCapture == "typing" { startTyping() }
      #endif
    }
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
      Text("Talk to Visor").font(.system(size: 15, weight: .semibold)).foregroundStyle(Palette.text)

      Spacer()

      HStack(spacing: Space.xs) {
        Text("Hands-free").font(.system(size: 13)).foregroundStyle(Palette.muted).accessibilityHidden(true)
        Toggle("Hands-free", isOn: $handsFree).toggleStyle(BoardSwitchStyle())
      }
      .help("Keep listening after each answer")

      Button {
        app.closeMascot()
      } label: {
        Image(systemName: "xmark")
          .font(.system(size: 12, weight: .semibold))
          .foregroundStyle(Palette.muted)
          .frame(width: 32, height: 32)
          .background(Palette.text.opacity(0.08), in: .circle)
          .contentShape(.circle)
      }
      .buttonStyle(.plain)
      .padding(.leading, Space.xs)
      .help("Close Talk to Visor")
      .accessibilityLabel("Close")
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
        TalkEye(phase: model.phase, levels: model.levels, size: Self.eye)
      }
      .buttonStyle(.plain)
      .disabled(handsFree)
      .help("Talk")
      .accessibilityLabel("Talk")

      Text(state.title).font(.system(size: 17, weight: .semibold)).foregroundStyle(Palette.text)

      Text(state.detail)
        .font(.system(size: 13))
        .foregroundStyle(Palette.dim)
        .multilineTextAlignment(.center)

      if model.phase == .microphoneOff, let settings = VoiceSession.MicrophoneOff.settings {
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
    case .microphoneOff: ("Microphone off", VoiceSession.MicrophoneOff().localizedDescription)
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
      .onGeometryChange(for: CGFloat.self) {
        $0.size.height
      } action: {
        conversationHeight = $0
      }
    }
    .defaultScrollAnchor(.bottom)
    .scrollIndicators(.automatic)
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
        .buttonStyle(TalkPillStyle(kind: .prominent, height: 28))
        .help(TalkHotKey.label.map { "Answer out loud (\($0))" } ?? "Answer out loud")

      if app.voiceChat != nil {
        Button("Open in Visor") { app.openVoiceChat() }
          .buttonStyle(TalkPillStyle(kind: .bordered, height: 28))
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
        Bars(levels: model.talkLevels, color: Palette.dim, dashed: true, width: 4, spacing: 3, height: 14).fixedSize()
      }
      .accessibilityLabel("Thinking")
    default:
      EmptyView()
    }
  }

  private func said(_ text: String) -> some View {
    Text(text)
      .font(.system(size: 15))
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
        .font(.system(size: 15))
        .foregroundStyle(Palette.text)
        .lineSpacing(6)
        .textSelection(.enabled)
        .padding(.top, 2)
        .frame(maxWidth: .infinity, alignment: .leading)
    }
    .itemActions {
      copy(text)

      if app.voiceChat != nil { Button("Open Voice Chat", systemImage: "bubble.left") { app.openVoiceChat() } }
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
          Bars(
            levels: model.talkLevels, color: model.phase.barColor, dashed: model.phase == .thinking, width: 8.4,
            spacing: 6.3, height: 42)
        }
      }
      .frame(height: 46)
      .transition(.opacity)

      HStack(spacing: 10) {
        microphone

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

  private var microphone: some View {
    Button {
      choosingMicrophone.toggle()
    } label: {
      HStack(spacing: Space.xs) {
        Image(systemName: "mic").font(.system(size: 14)).foregroundStyle(Palette.muted)
        Text(Microphones.current).lineLimit(1)
        Image(systemName: "chevron.down").font(.system(size: 10, weight: .medium)).foregroundStyle(Palette.dim)
      }
    }
    .buttonStyle(TalkPillStyle(kind: .bordered))
    .help("Choose the microphone")
    .popover(isPresented: $choosingMicrophone, arrowEdge: .top) {
      MicrophonePicker { start() }
    }
  }

  private var field: some View {
    HStack(spacing: Space.sm) {
      TextField("Ask Visor anything", text: $draft)
        .boardField(height: 36)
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

private struct MicrophonePicker: View {
  let chose: () -> Void
  @Environment(\.dismiss) private var dismiss
  @State private var chosen = Microphones.chosen
  @State private var keyed: Int?
  private let choices: [(uid: String?, name: String)] =
    [(nil, "System Default")] + Microphones.all.map { ($0.id, $0.name) }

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
