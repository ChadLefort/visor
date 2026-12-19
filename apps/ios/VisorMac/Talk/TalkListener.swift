import AppKit
import SwiftUI
import VisorKit

struct TalkListener: View {
  let request: MascotRequest
  @Environment(AppModel.self) private var app
  @Environment(\.openWindow) private var openWindow
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var model = MascotModel()
  @State private var answered: String?

  private static let eye: CGFloat = 46
  private static let overlap: CGFloat = 14
  private static let row: CGFloat = 26
  private static let above: CGFloat = 16
  private static let below: CGFloat = 6
  private static let narrowest: CGFloat = 200
  private static let widestCapsule: CGFloat = 380
  private static let widestCard: CGFloat = 420
  private static let lingers = Duration.seconds(5)
  private static let waitsOnAnswer = Duration.seconds(12)
  private static let quietClose = Duration.milliseconds(900)

  var body: some View {
    VStack(spacing: Space.lg) {
      ZStack(alignment: .top) {
        surface.padding(.top, Self.eye - Self.overlap)

        TalkEye(phase: model.phase, levels: model.levels, size: Self.eye)
      }

      if TalkHotKey.label != nil { hint }
    }
    .animation(reduceMotion ? .easeOut(duration: 0.2) : .smooth(duration: 0.3, extraBounce: 0.08), value: stage)
    .accessibilityElement(children: .contain)
    .accessibilityLabel("Talk to Visor")
    .task { model.start(app, handsFree: false, opening: .untilPause) }
    .onChange(of: request.ask) { model.summoned() }
    .onChange(of: model.phase, initial: true) { _, phase in
      if phase == .speaking { answered = model.reply } else if phase == .listening { answered = nil }
    }
    .task(id: stage) { await closeWhenDone() }
    .onChange(of: stage == .asking, initial: true) { _, asking in TalkHotKey.takeOpen(asking && app.voiceChat != nil) }
    .onDisappear {
      model.stop()
      TalkHotKey.takeOpen(false)
    }
  }

  // MARK: The capsule and its cards

  private enum Stage: Equatable {
    case listening, hearing, thinking, answering, done, asking, problem, quiet
  }

  private var stage: Stage {
    switch model.phase {
    case .starting: .listening
    case .listening: model.heard.isEmpty ? .listening : .hearing
    case .thinking: .thinking
    case .speaking: .answering
    case .ready, .resting: answered == nil ? .quiet : model.asks ? .asking : .done
    case .failed, .microphoneOff: .problem
    }
  }

  @ViewBuilder
  private var surface: some View {
    switch stage {
    case .listening, .quiet:
      capsule { bars(scale: 1) }
    case .hearing:
      capsule {
        ViewThatFits(in: .horizontal) {
          heard.fixedSize()

          heard
            .truncationMode(.head)
            .mask {
              LinearGradient(
                stops: [.init(color: .clear, location: 0), .init(color: .black, location: 0.22)],
                startPoint: .leading, endPoint: .trailing)
            }
        }

        bars(scale: 0.6)
      }
    case .thinking:
      capsule {
        bars(scale: 1).mask { Shimmer(count: model.levels.count, width: 5, spacing: 4) }
        Text("Thinking").font(.system(size: 15)).foregroundStyle(Palette.muted).fixedSize()
      }
    case .answering:
      card(radius: Space.xl) {
        VStack(alignment: .leading, spacing: 10) {
          reply(model.reply)

          HStack(spacing: 10) {
            bars(scale: 0.5)
            Text(TalkHotKey.label.map { "Speaking · \($0) to interrupt" } ?? "Speaking")
              .font(.system(size: 12))
              .foregroundStyle(Palette.dim)
          }
        }
      }
    case .done:
      card(radius: 32) {
        HStack(spacing: 14) {
          Text(model.unsaid ?? answered ?? "")
            .font(.system(size: 14.5))
            .foregroundStyle(Palette.text)
            .lineLimit(2)
            .help(model.unsaid ?? answered ?? "")
            .frame(maxWidth: .infinity, alignment: .leading)

          if app.voiceChat != nil {
            Button("Open") { openChat() }
              .buttonStyle(TalkPillStyle(kind: .prominent, height: 28))
              .help("Open the voice chat in Visor")
          }
        }
      }
    case .asking:
      card(radius: Space.xl) {
        VStack(alignment: .leading, spacing: 12) {
          reply(model.unsaid ?? answered ?? "")

          HStack(spacing: Space.xs) {
            Button("Answer") { model.summoned() }
              .buttonStyle(TalkPillStyle(kind: .prominent, height: 28))
              .help("Answer out loud")

            Button("Not now") { app.closeMascot() }
              .buttonStyle(TalkPillStyle(kind: .bordered, height: 28))
              .help("Leave the question for later")

            Spacer(minLength: Space.sm)

            if app.voiceChat != nil {
              Button("⌘↩ open in Visor") { openChat() }
                .buttonStyle(.plain)
                .font(.system(size: 12))
                .foregroundStyle(Palette.dim)
                .help("Answer it in the voice chat")
            }
          }
        }
      }
    case .problem:
      card(radius: Space.xl) {
        VStack(alignment: .leading, spacing: Space.sm) {
          reply(problem)

          if model.phase == .microphoneOff, let settings = VoiceSession.MicrophoneOff.settings {
            Button("Open System Settings") { NSWorkspace.shared.open(settings) }
              .buttonStyle(TalkPillStyle(kind: .bordered, height: 28))
          }
        }
      }
    }
  }

  private var heard: some View {
    Text(model.heard)
      .font(.system(size: 15))
      .foregroundStyle(Palette.text)
      .lineLimit(1)
      .contentTransition(.opacity)
  }

  private func capsule(@ViewBuilder content: () -> some View) -> some View {
    HStack(spacing: 14) { content() }
      .frame(height: Self.row)
      .padding(.horizontal, 14)
      .padding(.top, Self.above)
      .padding(.bottom, Self.below)
      .frame(minWidth: Self.narrowest)
      .listenerGlass(radius: Space.xl)
      .frame(width: Self.widestCapsule)
      .transition(.opacity)
  }

  private func card(radius: CGFloat, @ViewBuilder content: () -> some View) -> some View {
    content()
      .padding(.horizontal, Space.xl)
      .padding(.top, Self.overlap + 11)
      .padding(.bottom, 14)
      .frame(minWidth: Self.narrowest, minHeight: Self.above + Self.row + Self.below, alignment: .leading)
      .listenerGlass(radius: radius)
      .frame(width: Self.widestCard)
      .transition(.opacity)
  }

  private func reply(_ text: String) -> some View {
    Text(text)
      .font(.system(size: 15))
      .foregroundStyle(Palette.text)
      .lineSpacing(4.5)
      .lineLimit(7)
      .fixedSize(horizontal: false, vertical: true)
  }

  private func bars(scale: CGFloat) -> some View {
    Bars(
      levels: model.talkLevels, color: model.phase.barColor, dashed: model.phase == .thinking, width: 5 * scale,
      spacing: 4 * scale, height: Self.row * scale
    )
    .fixedSize()
  }

  private var problem: String {
    switch model.phase {
    case .failed(let message): message
    case .microphoneOff: VoiceSession.MicrophoneOff().localizedDescription
    default: ""
    }
  }

  // MARK: The key hint

  private var hint: some View {
    HStack(spacing: Space.xs) {
      ForEach(TalkHotKey.keys, id: \.self) { HintKey(text: $0) }
      Text(hotKeyDoes)

      Rectangle().fill(Palette.text.opacity(0.15)).frame(width: 1, height: 14).padding(.horizontal, Space.xxs)

      HintKey(text: "esc")
      Text(stage == .done || stage == .asking || stage == .problem ? "close" : "cancel")
    }
    .font(.system(size: 12.5))
    .foregroundStyle(Palette.muted)
    .padding(.horizontal, 14)
    .padding(.vertical, 6)
    .glassEffect(.regular.tint(Palette.bg.opacity(0.55)), in: .rect(cornerRadius: 14))
  }

  private var hotKeyDoes: String {
    switch stage {
    case .listening, .hearing: "stop and send"
    case .thinking, .answering: "interrupt"
    case .asking: "answer"
    case .done, .problem, .quiet: "talk again"
    }
  }

  // MARK: Closing

  private func closeWhenDone() async {
    let wait: Duration

    switch stage {
    case .done, .problem: wait = Self.lingers
    case .asking: wait = Self.waitsOnAnswer
    case .quiet: wait = Self.quietClose
    case .listening, .hearing, .thinking, .answering: return
    }

    try? await Task.sleep(for: wait)

    if !Task.isCancelled { app.closeMascot() }
  }

  private func openChat() {
    openWindow(id: VisorWindow.main)
    app.openVoiceChat()
  }
}

private struct HintKey: View {
  let text: String

  var body: some View {
    Text(text)
      .font(.system(size: 11.5))
      .foregroundStyle(Palette.muted)
      .fixedSize()
      .padding(.horizontal, 6)
      .frame(minWidth: 22, minHeight: 22)
      .background(Palette.text.opacity(0.1), in: .rect(cornerRadius: 6))
      .overlay { RoundedRectangle(cornerRadius: 6).strokeBorder(Palette.text.opacity(0.12)) }
  }
}

private struct Shimmer: View {
  let count: Int
  let width: CGFloat
  let spacing: CGFloat
  @Environment(\.accessibilityReduceMotion) private var still

  var body: some View {
    TimelineView(.animation(paused: still)) { timeline in
      let time = timeline.date.timeIntervalSinceReferenceDate

      HStack(spacing: spacing) {
        ForEach(0..<count, id: \.self) { index in
          let wave = 0.5 - 0.5 * cos(2 * .pi * (time - Double(index) * 0.08) / 1.2)

          Rectangle().frame(width: width).opacity(still ? 1 : 0.25 + 0.75 * wave)
        }
      }
    }
  }
}

extension View {
  fileprivate func listenerGlass(radius: CGFloat) -> some View {
    talkSurface(radius: radius, tint: 0.82)
  }
}
