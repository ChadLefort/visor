import SwiftUI
import VisorKit

struct ComposerCard<Chips: View>: View {
  let textSource: ComposerTextSource
  var focused: FocusState<Bool>.Binding
  let placeholder: String
  var mode = ComposerMode.message
  let dictation: Dictation
  let canSend: Bool
  var working = false
  var attach: (() -> Void)?
  var tray: AttachmentTray?
  var lead: AnyView?
  let chips: Chips?
  let send: () -> Void
  var stop: () -> Void = {}
  var stopLabel = "Stop"
  var showDictationAlert = true
  var slim = false
  var mentionTokens: Set<String> = []
  var onShellTrigger: ((String, Bool) -> Bool)?
  var onExitShell: (() -> Void)?
  var onStopShell: (() -> Void)?
  var onStash: (() -> Void)?
  var macFocused: Binding<Bool>?
  var focusRequest = 0
  var blurRequest = 0
  @Environment(\.accessibilityReduceMotion) private var still
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var ownMacFocused = false
  @State private var ownBlurRequest = 0
  var caret: Binding<TextSelection?>?
  var removeLastClip: (() -> Bool)?

  init(
    textSource: ComposerTextSource, focused: FocusState<Bool>.Binding, placeholder: String,
    mode: ComposerMode = .message, dictation: Dictation, canSend: Bool, working: Bool = false,
    attach: (() -> Void)? = nil, tray: AttachmentTray? = nil, lead: AnyView? = nil, chips: Chips?,
    send: @escaping () -> Void, stop: @escaping () -> Void = {}, stopLabel: String = "Stop",
    showDictationAlert: Bool = true, slim: Bool = false, mentionTokens: Set<String> = [],
    onShellTrigger: ((String, Bool) -> Bool)? = nil, onExitShell: (() -> Void)? = nil,
    onStopShell: (() -> Void)? = nil, onStash: (() -> Void)? = nil, macFocused: Binding<Bool>? = nil,
    focusRequest: Int = 0, blurRequest: Int = 0, caret: Binding<TextSelection?>? = nil,
    removeLastClip: (() -> Bool)? = nil
  ) {
    self.textSource = textSource
    self.focused = focused
    self.placeholder = placeholder
    self.mode = mode
    self.dictation = dictation
    self.canSend = canSend
    self.working = working
    self.attach = attach
    self.tray = tray
    self.lead = lead
    self.chips = chips
    self.send = send
    self.stop = stop
    self.stopLabel = stopLabel
    self.showDictationAlert = showDictationAlert
    self.slim = slim
    self.mentionTokens = mentionTokens
    self.onShellTrigger = onShellTrigger
    self.onExitShell = onExitShell
    self.onStopShell = onStopShell
    self.onStash = onStash
    self.macFocused = macFocused
    self.focusRequest = focusRequest
    self.blurRequest = blurRequest
    self.caret = caret
    self.removeLastClip = removeLastClip
  }

  init(
    text: Binding<String>, focused: FocusState<Bool>.Binding, placeholder: String, mode: ComposerMode = .message,
    dictation: Dictation, canSend: Bool, working: Bool = false, attach: (() -> Void)? = nil,
    tray: AttachmentTray? = nil, lead: AnyView? = nil, chips: Chips?, send: @escaping () -> Void,
    stop: @escaping () -> Void = {}, stopLabel: String = "Stop", showDictationAlert: Bool = true, slim: Bool = false,
    mentionTokens: Set<String> = [], onShellTrigger: ((String, Bool) -> Bool)? = nil,
    onExitShell: (() -> Void)? = nil, onStopShell: (() -> Void)? = nil, onStash: (() -> Void)? = nil,
    macFocused: Binding<Bool>? = nil, focusRequest: Int = 0, blurRequest: Int = 0,
    caret: Binding<TextSelection?>? = nil, removeLastClip: (() -> Bool)? = nil
  ) {
    self.init(
      textSource: .binding(text), focused: focused, placeholder: placeholder, mode: mode, dictation: dictation,
      canSend: canSend, working: working, attach: attach, tray: tray, lead: lead, chips: chips, send: send,
      stop: stop, stopLabel: stopLabel, showDictationAlert: showDictationAlert, slim: slim,
      mentionTokens: mentionTokens, onShellTrigger: onShellTrigger, onExitShell: onExitShell,
      onStopShell: onStopShell, onStash: onStash, macFocused: macFocused, focusRequest: focusRequest,
      blurRequest: blurRequest, caret: caret, removeLastClip: removeLastClip)
  }

  private var macFocusBinding: Binding<Bool> { macFocused ?? $ownMacFocused }

  private var isFocused: Bool {
    #if os(macOS)
      macFocusBinding.wrappedValue
    #else
      focused.wrappedValue
    #endif
  }

  var body: some View {
    layout {
      if let lead, !slim { lead }

      if let tray, !slim { tray.padding(.top, 4) }

      ComposerTextField(
        source: textSource, focused: focused, macFocused: macFocusBinding, focusRequest: focusRequest,
        blurRequest: blurRequest + ownBlurRequest, placeholder: placeholder, mode: mode, dictation: dictation,
        slim: slim, trayPresent: tray != nil, mentionTokens: mentionTokens, onShellTrigger: onShellTrigger,
        caret: caret)

      if dictation.active {
        DictationBar(dictation: dictation).transition(Motion.handOff)
      } else {
        HStack(spacing: 2) {
          if !slim { tools }

          if !slim { ComposerVimBadge(focused: isFocused) }

          if !mode.isShell {
            icon(.symbol("mic"), "Dictate", tint: Palette.text) { dictation.start(into: textSource.binding) }
          }

          if working && !canSend {
            StopButton(label: stopLabel, action: stop)
          } else {
            SendButton(enabled: canSend, action: send)
          }
        }
        .transition(Motion.handOff)
      }
    }
    .padding(slim ? ComposerLook.slimCard : ComposerLook.card)
    .composerCard()
    .composerHandle(shown: !slim)
    .composerKeys(
      focused: isFocused, shell: mode.isShell, canSend: canSend, send: send,
      leave: {
        focused.wrappedValue = false
        ownBlurRequest += 1
      },
      removeLastClip: { removeLastClip?() ?? false }, onExitShell: onExitShell, onStopShell: onStopShell,
      onStash: onStash
    )
    .animation(Motion.unfold(still: still), value: dictation.phase)
    .dictationFailureAlert(showDictationAlert ? dictation : nil)
  }

  private var layout: AnyLayout {
    slim
      ? AnyLayout(HStackLayout(alignment: .center, spacing: 0))
      : AnyLayout(VStackLayout(alignment: .leading, spacing: ComposerLook.cardStack))
  }

  @ViewBuilder private var tools: some View {
    if let attach, !mode.isShell {
      icon(.symbol("plus"), "Add attachment", tint: Palette.text, attach).composerAttach()
    }

    if case .terminal(let back) = mode { icon(.prompt, "Back to the terminal", tint: Palette.text, back) }

    if let chips {
      chips.frame(maxWidth: .infinity, alignment: .leading).composerChipRow()
    } else {
      Spacer(minLength: 8)
    }
  }

  private func icon(_ glyph: ComposerGlyph, _ label: String, tint: Color, _ action: @escaping () -> Void) -> some View {
    Button(action: action) {
      glyph.frame(width: ComposerLook.control.width, height: ComposerLook.control.height).contentShape(.rect)
    }
    .foregroundStyle(tint)
    .hint(label)
  }
}

private struct ComposerTextField: View {
  let source: ComposerTextSource
  var focused: FocusState<Bool>.Binding
  @Binding var macFocused: Bool
  var focusRequest = 0
  var blurRequest = 0
  let placeholder: String
  let mode: ComposerMode
  let dictation: Dictation
  let slim: Bool
  let trayPresent: Bool
  let mentionTokens: Set<String>
  var onShellTrigger: ((String, Bool) -> Bool)?
  var caret: Binding<TextSelection?>?
  @Environment(\.composerCaret) private var caretEye
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var ownCaret: TextSelection?
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var fallbackSelection = NSRange(location: 0, length: 0)
  @State private var typed = ""
  @State private var fieldWidth: CGFloat = 0

  var body: some View {
    let text = source.text
    let revealing = dictation.heard.flatMap { $0.text == text ? $0 : nil }
    let commandToken = ComposerLook.commandToken && !mode.isShell && SlashMatching.isQuery(text)
    let font: Font = commandToken ? .mono(16) : mono ? .mono(15) : ComposerText.font

    #if os(macOS)
      let editorMode: MarkdownEditorMode =
        switch mode {
        case .message: .markdown
        case .shell: .shell
        case .terminal: .plain
        }

      StoredComposerRoom { storedHeight in
        ZStack(alignment: .topLeading) {
          MarkdownTextView(
            text: typing, selectionRange: source.selectionBinding(fallback: $fallbackSelection),
            isFocused: $macFocused, focusTrigger: focused, focusRequest: focusRequest, blurRequest: blurRequest,
            placeholder: placeholder, mode: editorMode, baseSize: ComposerText.size,
            lineSpacing: slim ? 0 : MarkdownLook.lineSpacing,
            inset: slim ? ComposerLook.slimField : EdgeInsets(),
            minHeight: slim ? 0 : storedHeight,
            maxHeight: slim ? ComposerLook.control.height : max(320, storedHeight),
            maxLength: ServerLimits.server.message, submitsOnReturn: true, commandToken: ComposerLook.commandToken,
            mentionTokens: mode.isShell ? [] : mentionTokens, caretRevision: source.caretRevision,
            selectionRevision: source.selectionRevision, accessibilityLabelText: placeholder,
            accessibilityIdentifierText: "composer-field", onShellTrigger: onShellTrigger,
            onCaretAcross: caretEye.map { eye in { eye.follow($0) } }
          )
          .animation(nil) { $0.opacity(revealing == nil ? 1 : 0) }

          if let revealing {
            DictationReveal(heard: revealing, lines: ComposerText.lines) { dictation.revealed(revealing) }
              .font(font)
              .transition(.identity)
              .id(revealing.count)
          }
        }
      }
      .padding(.horizontal, 6)
      .padding(.top, slim ? 0 : !trayPresent ? ComposerLook.fieldTop : 4)
      .padding(.bottom, slim ? 0 : 4)
    #else
      ZStack(alignment: .topLeading) {
        TextField(
          placeholder, text: typing, selection: selection, prompt: Text(placeholder).foregroundStyle(Palette.dim),
          axis: .vertical
        )
        .lineLimit(ComposerText.lines)
        .font(font)
        .foregroundStyle(commandToken ? AnyShapeStyle(Palette.accent) : AnyShapeStyle(.primary))
        .animation(nil) { $0.opacity(revealing == nil ? 1 : 0) }
        .focused(focused)
        .onGeometryChange(for: CGFloat.self) {
          $0.size.width
        } action: {
          fieldWidth = $0
        }

        if let revealing {
          DictationReveal(heard: revealing, lines: ComposerText.lines) { dictation.revealed(revealing) }
            .font(font)
            .transition(.identity)
            .id(revealing.count)
        }
      }
      .padding(.horizontal, 6)
      .padding(.top, slim ? 0 : !trayPresent ? ComposerLook.fieldTop : 4)
      .padding(.bottom, slim ? 0 : 4)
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
        Task { selection.wrappedValue = TextSelection(insertionPoint: source.text.endIndex) }
      }
      .onChange(of: source.caretRevision, initial: true) { _, revision in
        if revision > 0 {
          Task { selection.wrappedValue = TextSelection(insertionPoint: source.text.endIndex) }
        }
      }
    #endif
  }

  private var mono: Bool {
    if case .message = mode { false } else { true }
  }

  private var selection: Binding<TextSelection?> { caret ?? $ownCaret }

  private var typing: Binding<String> {
    Binding {
      source.text
    } set: {
      typed = $0
      source.updateTyped($0)
    }
  }

  private func reportCaret() {
    guard let caretEye, focused.wrappedValue, case .selection(let range) = selection.wrappedValue?.indices else {
      return
    }

    caretEye.follow(
      ComposerCaret.across(source.text, caret: range.upperBound, font: ComposerText.platformFont, width: fieldWidth))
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
    case .symbol(let name): Image(systemName: name).font(.system(size: ComposerLook.glyph, weight: .regular))
    case .prompt: Text(">_").font(.mono(ComposerLook.glyph - 2, weight: .semibold)).tracking(-1)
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
      Image(systemName: "arrow.up").font(ChatFont.body.weight(.semibold))
        .frame(width: ComposerLook.send.width, height: ComposerLook.send.height)
    }
    .glassButton(prominent: true)
    .buttonBorderShape(.circle)
    .tint(enabled ? Palette.accent : Palette.panelLight)
    .foregroundStyle(enabled ? Palette.onAccent : Palette.dim)
    .disabled(!enabled)
    .id(enabled)
    .sensoryFeedback(.impact(weight: .light), trigger: sent)
    .hint("Send")
  }
}

struct StopButton: View {
  var label = "Stop"
  let action: () -> Void
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var spinning = false

  var body: some View {
    Button(action: action) {
      Image(systemName: "stop.fill").font(ChatFont.caption.weight(.bold))
        .frame(width: ComposerLook.send.width, height: ComposerLook.send.height)
    }
    .glassButton(prominent: true)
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
    .hint(label)
  }
}

struct ComposerChips<Content: View>: View {
  @ViewBuilder let content: () -> Content
  #if !os(macOS)
    @State private var more = (before: false, after: false)
  #endif

  var body: some View {
    #if os(macOS)
      ViewThatFits(in: .horizontal) {
        HStack(spacing: 6) { content() }.padding(.horizontal, 2)

        ScrollView(.horizontal, showsIndicators: false) {
          HStack(spacing: 6) { content() }.padding(.horizontal, 2)
        }
        .scrollEdgeFades(.horizontal)
        .environment(\.composerChipsNarrow, true)
      }
      .frame(maxWidth: .infinity, alignment: .leading)
    #else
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
    #endif
  }
}

struct ChipLabel: View {
  let title: String
  let systemImage: String?
  var mono = false
  var active = false
  var open = false

  init(_ title: String, systemImage: String? = nil, mono: Bool = false, active: Bool = false, open: Bool = false) {
    self.title = title
    self.systemImage = systemImage
    self.mono = mono
    self.active = active
    self.open = open
  }

  var body: some View {
    HStack(spacing: 5) {
      if let systemImage { Image(systemName: systemImage).font(ChatFont.caption) }
      Text(title).font(mono ? .mono(12) : ChatFont.chip).lineLimit(1)
    }
    .foregroundStyle(active ? Palette.accent : Palette.muted)
    .chip(open: open)
  }
}

struct ReplyChips: View {
  let offer: SuggestedReplies
  let dismiss: () -> Void
  let pick: (String) -> Void

  var body: some View {
    VStack(alignment: .leading, spacing: 10) {
      HStack(alignment: .firstTextBaseline, spacing: 8) {
        Image(systemName: "arrowshape.turn.up.left").font(ChatFont.subheadline).foregroundStyle(Palette.accent)
        Text(offer.question ?? "Suggested replies")
          .font(ChatFont.subheadline.weight(.semibold))
          .foregroundStyle(Palette.text)
          .frame(maxWidth: .infinity, alignment: .leading)

        Button("Dismiss suggested replies", systemImage: "xmark") {
          withAnimation(.snappy) { dismiss() }
        }
        .labelStyle(.iconOnly)
        .font(ChatFont.footnote.weight(.semibold))
        .foregroundStyle(Palette.dim)
        .frame(width: 44, height: 44)
        .contentShape(.rect)
        .hint("Dismiss suggested replies")
        .padding(.vertical, -14)
        .padding(.trailing, -10)
      }

      WrappingRow(spacing: 6) {
        ForEach(offer.replies, id: \.self) { reply in
          Button {
            pick(reply)
          } label: {
            Text(reply)
              .font(ChatFont.subheadline.weight(.medium))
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
