import SwiftUI
import VisorKit

struct ComposerInput: View {
  @Environment(AppModel.self) private var app
  let placeholder: String
  let write: () -> Void
  let dictate: () -> Void

  var body: some View {
    HStack(spacing: 10) {
      field

      Button {
        app.openMascot()
      } label: {
        MascotMark().frame(width: 26).frame(width: 48, height: 48).contentShape(.circle)
      }
      .foregroundStyle(Palette.accent)
      .glassEffect(Palette.glass.interactive(), in: .circle)
      .accessibilityLabel("Ask Visor")
    }
  }

  private var field: some View {
    HStack(spacing: 4) {
      Button(action: write) {
        Text(placeholder)
          .foregroundStyle(Palette.dim)
          .lineLimit(1)
          .frame(maxWidth: .infinity, minHeight: 48, alignment: .leading)
          .padding(.leading, 18)
          .contentShape(.rect)
      }
      .accessibilityLabel("Write a message")
      .accessibilityIdentifier("composer-field")

      Button(action: dictate) {
        ComposerGlyph.symbol("mic").frame(width: 46, height: 48).contentShape(.rect)
      }
      .foregroundStyle(Palette.text)
      .accessibilityLabel("Dictate")
    }
    .padding(.trailing, 4)
    .glassEffect(Palette.glass.interactive(), in: .capsule)
  }
}

enum ComposerMode {
  case message
  case shell
  case terminal(back: () -> Void)
}

struct ComposerCard<Chips: View>: View {
  @Binding var text: String
  var focused: FocusState<Bool>.Binding
  let placeholder: String
  var mode = ComposerMode.message
  let dictation: Dictation
  let canSend: Bool
  var working = false
  var attach: (() -> Void)?
  var tray: AttachmentTray?
  let chips: Chips?
  let send: () -> Void
  var stop: () -> Void = {}
  var showDictationAlert = true
  @Environment(\.composerCaret) private var caretEye
  @Environment(\.accessibilityReduceMotion) private var still
  var caret: Binding<TextSelection?>?
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var ownCaret: TextSelection?
  @State private var typed = ""
  @State private var fieldWidth: CGFloat = 0

  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      if let tray { tray.padding(.top, 4) }

      ZStack(alignment: .topLeading) {
        TextField(
          placeholder, text: typing, selection: selection, prompt: Text(placeholder).foregroundStyle(Palette.dim),
          axis: .vertical
        )
        .lineLimit(2...6)
        .font(font)
        .animation(nil) { $0.opacity(revealing == nil ? 1 : 0) }
        .focused(focused)
        .onGeometryChange(for: CGFloat.self) {
          $0.size.width
        } action: {
          fieldWidth = $0
        }

        if let revealing {
          DictationReveal(heard: revealing, lines: 2...6) { dictation.revealed(revealing) }
            .font(font)
            .transition(.identity)
            .id(revealing.count)
        }
      }
      .padding(.horizontal, 6)
      .padding(.top, tray == nil ? 12 : 4)
      .padding(.bottom, 4)
      // Focusing sets the caret for the first time, which isn't the owner moving it.
      .onChange(of: selection.wrappedValue) { before, _ in
        if before != nil { reportCaret() }
      }
      // oxlint-disable-next-line visor/comments -- SwiftUI leaves a bound caret at its old offset on outside edits
      // SwiftUI keeps a bound caret at its old offset when the text changes from outside the field, so a picked
      // mention or command would take the next words in its middle. Deferred like NewChatComposer's, past focusing.
      .onChange(of: text) { _, next in
        guard next != typed else { return }

        typed = next
        Task { selection.wrappedValue = TextSelection(insertionPoint: text.endIndex) }
      }

      if dictation.active {
        DictationBar(dictation: dictation).transition(Motion.handOff)
      } else {
        HStack(spacing: 2) {
          if let attach { icon(.symbol("plus"), "Add attachment", tint: Palette.text, attach) }

          if case .terminal(let back) = mode { icon(.prompt, "Back to the terminal", tint: Palette.text, back) }

          if let chips {
            chips.frame(maxWidth: .infinity, alignment: .leading)
          } else {
            Spacer(minLength: 8)
          }

          icon(.symbol("mic"), "Dictate", tint: Palette.text) { dictation.start(into: $text) }

          if working && !canSend {
            StopButton(action: stop)
          } else {
            SendButton(enabled: canSend, action: send)
          }
        }
        .transition(Motion.handOff)
      }
    }
    .padding(.horizontal, 10)
    .padding(.vertical, 8)
    .composerSurface()
    .animation(Motion.unfold(still: still), value: dictation.phase)
    .dictationFailureAlert(showDictationAlert ? dictation : nil)
  }

  private var selection: Binding<TextSelection?> { caret ?? $ownCaret }

  private var typing: Binding<String> {
    Binding {
      text
    } set: {
      typed = $0
      text = $0
    }
  }

  private var font: Font { mono ? .mono(15) : .body }

  // oxlint-disable-next-line visor/comments
  // Words dictation just typed, drawn in place of the field while they come in. Editing them shows the field again.
  private var revealing: Dictation.Heard? { dictation.heard.flatMap { $0.text == text ? $0 : nil } }

  private var mono: Bool {
    if case .message = mode { false } else { true }
  }

  private func reportCaret() {
    guard let caretEye, focused.wrappedValue, case .selection(let range) = selection.wrappedValue?.indices else {
      return
    }

    caretEye.follow(
      ComposerCaret.across(text, caret: range.upperBound, font: .preferredFont(forTextStyle: .body), width: fieldWidth))
  }

  private func icon(_ glyph: ComposerGlyph, _ label: String, tint: Color, _ action: @escaping () -> Void) -> some View {
    Button(action: action) {
      glyph.frame(width: 42, height: 40).contentShape(.rect)
    }
    .foregroundStyle(tint)
    .accessibilityLabel(label)
  }
}

extension ComposerCard where Chips == EmptyView {
  init(
    text: Binding<String>, focused: FocusState<Bool>.Binding, placeholder: String, mode: ComposerMode = .message,
    dictation: Dictation, canSend: Bool, attach: (() -> Void)? = nil, tray: AttachmentTray? = nil,
    showDictationAlert: Bool = true, send: @escaping () -> Void
  ) {
    self.init(
      text: text, focused: focused, placeholder: placeholder, mode: mode, dictation: dictation, canSend: canSend,
      attach: attach, tray: tray, chips: nil, send: send, showDictationAlert: showDictationAlert)
  }
}

enum ComposerGlyph: View {
  case symbol(String)
  case prompt

  var body: some View {
    switch self {
    case .symbol(let name): Image(systemName: name).font(.system(size: 19, weight: .regular))
    case .prompt: Text(">_").font(.mono(17, weight: .semibold)).tracking(-1)
    }
  }
}

struct SendButton: View {
  let enabled: Bool
  let action: () -> Void
  @State private var sent = 0

  var body: some View {
    Button {
      sent += 1
      action()
    } label: {
      Image(systemName: "arrow.up").font(.body.weight(.semibold)).frame(width: 22, height: 26)
    }
    .buttonStyle(.glassProminent)
    .buttonBorderShape(.circle)
    .tint(enabled ? Palette.accent : Palette.panelLight)
    .foregroundStyle(enabled ? Palette.onAccent : Palette.dim)
    .disabled(!enabled)
    .sensoryFeedback(.impact(weight: .light), trigger: sent)
    .accessibilityLabel("Send")
  }
}

struct StopButton: View {
  let action: () -> Void
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var spinning = false

  var body: some View {
    Button(action: action) {
      Image(systemName: "stop.fill").font(.caption.weight(.bold)).frame(width: 22, height: 26)
    }
    .buttonStyle(.glassProminent)
    .buttonBorderShape(.circle)
    .tint(Palette.panelLight)
    .foregroundStyle(Palette.text)
    .overlay {
      if reduceMotion {
        Circle()
          .stroke(Palette.accent.opacity(0.6), lineWidth: 2)
          .padding(-2)
      } else {
        Circle()
          .trim(from: 0, to: 0.28)
          .stroke(Palette.accent, style: StrokeStyle(lineWidth: 2, lineCap: .round))
          .padding(-2)
          .rotationEffect(.degrees(spinning ? 360 : 0))
          .animation(.linear(duration: 0.9).repeatForever(autoreverses: false), value: spinning)
          .onAppear { spinning = true }
      }
    }
    .accessibilityLabel("Stop")
  }
}

struct ComposerChips<Content: View>: View {
  @ViewBuilder let content: () -> Content
  @State private var more = (before: false, after: false)

  var body: some View {
    ScrollView(.horizontal, showsIndicators: false) {
      HStack(spacing: 6) { content() }.padding(.horizontal, 2)
    }
    .onScrollGeometryChange(for: Bool.self) {
      $0.contentOffset.x > 1
    } action: { _, before in
      more.before = before
    }
    .onScrollGeometryChange(for: Bool.self) {
      $0.contentOffset.x + $0.containerSize.width < $0.contentSize.width - 1
    } action: { _, after in
      more.after = after
    }
    .mask {
      HStack(spacing: 0) {
        LinearGradient(colors: [.clear, .black], startPoint: .leading, endPoint: .trailing)
          .frame(width: more.before ? 20 : 0)
        Color.black
        LinearGradient(colors: [.black, .clear], startPoint: .leading, endPoint: .trailing)
          .frame(width: more.after ? 28 : 0)
      }
    }
    .animation(.easeOut(duration: 0.15), value: more.before)
    .animation(.easeOut(duration: 0.15), value: more.after)
  }
}

struct ChipLabel: View {
  let title: String
  let systemImage: String?
  var mono = false
  var active = false

  init(_ title: String, systemImage: String? = nil, mono: Bool = false, active: Bool = false) {
    self.title = title
    self.systemImage = systemImage
    self.mono = mono
    self.active = active
  }

  var body: some View {
    HStack(spacing: 5) {
      if let systemImage { Image(systemName: systemImage).font(.caption) }
      Text(title).font(mono ? .mono(12) : .caption.weight(.medium)).lineLimit(1)
    }
    .foregroundStyle(active ? Palette.accent : Palette.muted)
    .chip()
  }
}

extension View {
  func chip() -> some View {
    padding(.horizontal, 10)
      .frame(minHeight: 30)
      .fixedSize()
      .glassEffect(Palette.glass.interactive(), in: .capsule)
      .contentShape(.capsule)
  }
}

struct ReplyChips: View {
  let offer: SuggestedReplies
  let pick: (String) -> Void
  @State private var dismissed = false

  var body: some View {
    if !dismissed {
      VStack(alignment: .leading, spacing: 10) {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
          Image(systemName: "arrowshape.turn.up.left").font(.subheadline).foregroundStyle(Palette.accent)
          Text(offer.question ?? "Suggested replies")
            .font(.subheadline.weight(.semibold))
            .foregroundStyle(Palette.text)
            .frame(maxWidth: .infinity, alignment: .leading)

          Button("Dismiss suggested replies", systemImage: "xmark") {
            withAnimation(.snappy) { dismissed = true }
          }
          .labelStyle(.iconOnly)
          .font(.footnote.weight(.semibold))
          .foregroundStyle(Palette.dim)
          .frame(width: 44, height: 44)
          .contentShape(.rect)
          .padding(.vertical, -14)
          .padding(.trailing, -10)
        }

        WrappingRow(spacing: 6) {
          ForEach(offer.replies, id: \.self) { reply in
            Button {
              pick(reply)
            } label: {
              Text(reply)
                .font(.subheadline.weight(.medium))
                .foregroundStyle(Palette.text)
                .multilineTextAlignment(.leading)
                .padding(.horizontal, 12)
                .frame(minHeight: 44)
                .background(Palette.panelDark, in: .rect(cornerRadius: 10))
                .overlay(RoundedRectangle(cornerRadius: 10).stroke(Palette.borderSubtle))
                .contentShape(.rect)
            }
            .buttonStyle(.plain)
          }
        }
      }
      .padding(12)
      .panel(radius: 18)
      .overlay(RoundedRectangle(cornerRadius: 18).stroke(Palette.border))
      .accessibilityElement(children: .contain)
      .accessibilityLabel("Suggested replies")
    }
  }
}
