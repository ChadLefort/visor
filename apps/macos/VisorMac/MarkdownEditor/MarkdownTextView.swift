import AppKit
import SwiftUI
import VisorKit

@MainActor
final class LiveMarkdownNSTextView: NSTextView {
  var editorMode: MarkdownEditorMode = .markdown
  var maxLength: Int?
  var submitsOnReturn = false
  var onShellTrigger: ((String, Bool) -> Bool)?
  var onPasteboardAttach: ((NSPasteboard) -> Bool)?
  var onFocusChange: ((Bool) -> Void)?
  var onMarkedText: ((Bool) -> Void)?

  override func draw(_ dirtyRect: NSRect) {
    drawMentions(in: dirtyRect) { super.draw(dirtyRect) }
  }

  override func becomeFirstResponder() -> Bool {
    let became = super.becomeFirstResponder()

    if became { onFocusChange?(true) }

    return became
  }

  override func resignFirstResponder() -> Bool {
    let resigned = super.resignFirstResponder()

    if resigned { onFocusChange?(false) }

    return resigned
  }

  // oxlint-disable-next-line visor/comments -- NSTextView posts no text change for an input method's marked text
  override func setMarkedText(_ string: Any, selectedRange: NSRange, replacementRange: NSRange) {
    super.setMarkedText(string, selectedRange: selectedRange, replacementRange: replacementRange)
    onMarkedText?(hasMarkedText())
  }

  override func unmarkText() {
    let composed = hasMarkedText()

    super.unmarkText()

    if composed { didChangeText() }

    onMarkedText?(false)
  }

  override func insertText(_ string: Any, replacementRange: NSRange) {
    defer { onMarkedText?(hasMarkedText()) }

    let inserted = (string as? NSAttributedString)?.string ?? (string as? String) ?? ""

    if !hasMarkedText(), replacementRange.location == NSNotFound {
      if let onShellTrigger, onShellTrigger(inserted, self.string.isEmpty) { return }

      if editorMode == .markdown, inserted == "`" {
        let range = selectedRange()

        if range.length > 0,
          let wrapped = MarkdownEditing.wrapBacktick(
            MarkdownEdit(text: self.string, start: range.location, end: NSMaxRange(range))),
          accepts(nextText: wrapped.text)
        {
          applyEdit(wrapped)

          return
        }
      }
    }

    let target = replacementRange.location == NSNotFound ? selectedRange() : replacementRange
    let oldLength = (self.string as NSString).length
    let newLength = oldLength - target.length + (inserted as NSString).length

    guard accepts(oldLength: oldLength, newLength: newLength) else { return }

    super.insertText(inserted, replacementRange: replacementRange)
  }

  override func paste(_ sender: Any?) {
    if editorMode != .shell, let onPasteboardAttach, onPasteboardAttach(.general) { return }

    guard let raw = NSPasteboard.general.string(forType: .string) else { return }

    let normalized = raw.replacingOccurrences(of: "\r\n", with: "\n").replacingOccurrences(of: "\r", with: "\n")
    let range = selectedRange()
    let oldLength = (self.string as NSString).length
    let newLength = oldLength - range.length + (normalized as NSString).length

    guard accepts(oldLength: oldLength, newLength: newLength) else { return }

    if shouldChangeText(in: range, replacementString: normalized) {
      textStorage?.replaceCharacters(in: range, with: normalized)
      didChangeText()
      let end = range.location + (normalized as NSString).length

      setSelectedRange(NSRange(location: end, length: 0))
    }
  }

  override func doCommand(by selector: Selector) {
    if !submitsOnReturn, selector == #selector(NSResponder.insertNewline(_:)), handleMarkupNewline() {
      return
    }

    if selector == #selector(NSResponder.deleteBackward(_:)), handleMarkupBackspace() {
      return
    }

    super.doCommand(by: selector)
  }

  override func performKeyEquivalent(with event: NSEvent) -> Bool {
    if window?.firstResponder === self,
      !Keyboard.shared.preferences.vim || TextVim.shared.mode == .insert,
      handleFormattingShortcut(event)
    {
      return true
    }

    return super.performKeyEquivalent(with: event)
  }

  func willHandleFormattingShortcut(_ event: NSEvent) -> Bool {
    formattingAction(for: event) != nil
  }

  func handleFormattingShortcut(_ event: NSEvent) -> Bool {
    guard let action = formattingAction(for: event) else { return false }

    applyMarkdownFormat(action)

    return true
  }

  private func formattingAction(for event: NSEvent) -> MarkdownFormatAction? {
    guard editorMode == .markdown, !hasMarkedText(), let chord = KeyChord(event) else { return nil }

    let keys = Keyboard.shared.preferences.keys

    return MarkdownFormatAction.allCases.first { action in
      guard let keyId = action.keyAction else { return false }

      return keys.sequences(keyId).contains([chord])
    }
  }

  func applyMarkdownFormat(_ action: MarkdownFormatAction) {
    guard editorMode == .markdown else { return }

    let range = selectedRange()
    let next = action.apply(to: MarkdownEdit(text: string, start: range.location, end: NSMaxRange(range)))

    guard accepts(nextText: next.text) else { return }

    applyEdit(next)
  }

  func handleMarkupNewline() -> Bool {
    guard editorMode == .markdown else { return false }

    let range = selectedRange()
    let edit = MarkdownEdit(text: string, start: range.location, end: NSMaxRange(range))

    guard let next = MarkdownEditing.continueMarkupOnNewline(edit), accepts(nextText: next.text) else {
      return false
    }

    applyEdit(next)

    return true
  }

  func handleMarkupBackspace() -> Bool {
    guard editorMode == .markdown else { return false }

    let range = selectedRange()
    let edit = MarkdownEdit(text: string, start: range.location, end: NSMaxRange(range))

    guard let next = MarkdownEditing.deleteMarkupBackward(edit) else { return false }

    applyEdit(next)

    return true
  }

  func applyEdit(_ edit: MarkdownEdit) {
    let full = NSRange(location: 0, length: (string as NSString).length)

    if shouldChangeText(in: full, replacementString: edit.text) {
      textStorage?.replaceCharacters(in: full, with: edit.text)
      didChangeText()
      let safeStart = min(max(edit.start, 0), (string as NSString).length)
      let safeEnd = min(max(edit.end, safeStart), (string as NSString).length)

      setSelectedRange(NSRange(location: safeStart, length: safeEnd - safeStart))
    }
  }

  private func accepts(nextText: String) -> Bool {
    accepts(oldLength: (string as NSString).length, newLength: (nextText as NSString).length)
  }

  private func accepts(oldLength: Int, newLength: Int) -> Bool {
    guard let maxLength else { return true }

    return MarkdownEditing.acceptsLengthChange(oldLength: oldLength, newLength: newLength, limit: maxLength)
  }
}

struct MarkdownTextView: View {
  @Binding var text: String
  @Binding var selectionRange: NSRange
  @Binding var isFocused: Bool
  var focusTrigger: FocusState<Bool>.Binding? = nil
  var focusRequest = 0
  var blurRequest = 0
  let placeholder: String
  var mode: MarkdownEditorMode = .markdown
  var baseSize: CGFloat = FieldLook.size
  var lineSpacing: CGFloat = MarkdownLook.lineSpacing
  var inset: EdgeInsets = EdgeInsets(top: Space.sm, leading: Space.sm, bottom: Space.sm, trailing: Space.sm)
  var minHeight: CGFloat = 0
  var maxHeight: CGFloat? = nil
  var expandsToFill = false
  var maxLength: Int? = nil
  var submitsOnReturn = false
  var commandToken = false
  var mentions = MentionSources()
  var caretRevision = 0
  var selectionRevision = 0
  var accessibilityLabelText: String? = nil
  var accessibilityIdentifierText: String? = nil
  var onShellTrigger: ((String, Bool) -> Bool)? = nil
  var onCaretAcross: ((Double) -> Void)? = nil
  var formatTrigger: Binding<MarkdownFormatAction?>? = nil
  var mentionTyping: MentionTyping? = nil
  @Environment(\.composerIntake) private var intake
  @Environment(\.vimCovered) private var covered
  @State private var contentHeight: CGFloat = 0
  @State private var triggerFocusRequest = 0
  @State private var composing = false

  var body: some View {
    let theme = ThemeStore.shared.theme
    let resolvedHeight: CGFloat? =
      expandsToFill
      ? nil
      : min(max(max(contentHeight, singleLineHeight), minHeight), maxHeight ?? .greatestFiniteMagnitude)

    MarkdownTextViewRepresentable(
      text: $text, selectionRange: $selectionRange, isFocused: $isFocused,
      focusRequest: focusRequest + triggerFocusRequest, blurRequest: blurRequest, mode: mode, theme: theme,
      baseSize: baseSize, lineSpacing: lineSpacing, inset: inset, maxLength: maxLength,
      submitsOnReturn: submitsOnReturn, commandToken: commandToken, mentions: mentions,
      caretRevision: caretRevision, selectionRevision: selectionRevision,
      accessibilityLabelText: accessibilityLabelText ?? placeholder,
      accessibilityIdentifierText: accessibilityIdentifierText, placeholder: placeholder, intake: intake,
      onShellTrigger: onShellTrigger, onCaretAcross: onCaretAcross,
      onHeightChange: { next in
        if abs(contentHeight - next) > 0.5 {
          Task { @MainActor in contentHeight = next }
        }
      },
      formatTrigger: formatTrigger, mentionTyping: mentionTyping,
      onMarkedText: { if composing != $0 { composing = $0 } }
    )
    .padding(.horizontal, min(0, inset.leading - ProseLook.codePad))
    .background {
      if let focusTrigger {
        Color.clear
          .frame(width: 1, height: 1)
          // oxlint-disable-next-line visor/comments -- SwiftUI looks for another focusable view once a page with the focus leaves, also on pages it doesn't show
          .focusable(!covered)
          .focusEffectDisabled()
          .focused(focusTrigger)
          .allowsHitTesting(false)
          .accessibilityHidden(true)
          .onChange(of: focusTrigger.wrappedValue) { _, wanted in
            if wanted { triggerFocusRequest += 1 }
          }
      }
    }
    .frame(height: resolvedHeight)
    .frame(maxWidth: .infinity, maxHeight: expandsToFill ? .infinity : nil, alignment: .topLeading)
    .overlay(alignment: .topLeading) {
      if text.isEmpty, !composing {
        Text(placeholder)
          .font(mode == .shell ? .mono(baseSize - 1) : .system(size: baseSize))
          .foregroundStyle(Palette.dim)
          .lineLimit(1)
          .padding(.top, inset.top)
          .padding(.leading, inset.leading)
          .padding(.trailing, inset.trailing)
          .allowsHitTesting(false)
          .accessibilityHidden(true)
      }
    }
  }

  private var singleLineHeight: CGFloat {
    ceil(baseSize * 1.35 + lineSpacing + inset.top + inset.bottom)
  }
}

private struct MarkdownTextViewRepresentable: NSViewRepresentable {
  @Binding var text: String
  @Binding var selectionRange: NSRange
  @Binding var isFocused: Bool
  let focusRequest: Int
  let blurRequest: Int
  let mode: MarkdownEditorMode
  // swiftlint:disable:next unused_declaration - SwiftUI redraws the text for a new theme because this value changes
  let theme: VisorTheme
  let baseSize: CGFloat
  let lineSpacing: CGFloat
  let inset: EdgeInsets
  let maxLength: Int?
  let submitsOnReturn: Bool
  let commandToken: Bool
  let mentions: MentionSources
  let caretRevision: Int
  let selectionRevision: Int
  let accessibilityLabelText: String
  let accessibilityIdentifierText: String?
  let placeholder: String
  let intake: ComposerIntake?
  let onShellTrigger: ((String, Bool) -> Bool)?
  let onCaretAcross: ((Double) -> Void)?
  let onHeightChange: (CGFloat) -> Void
  var formatTrigger: Binding<MarkdownFormatAction?>?
  let mentionTyping: MentionTyping?
  let onMarkedText: (Bool) -> Void

  func makeCoordinator() -> Coordinator { Coordinator(self) }

  func makeNSView(context: Context) -> NSScrollView {
    let storage = NSTextStorage()
    let layoutManager = MarkdownLayoutManager()
    let glyphDelegate = MarkdownGlyphDelegate()
    let container = NSTextContainer(size: CGSize(width: 400, height: CGFloat.greatestFiniteMagnitude))

    layoutManager.delegate = glyphDelegate
    container.widthTracksTextView = true
    // oxlint-disable-next-line visor/comments -- an NSTextView draws nothing outside its container
    // A code chip that opens a line reaches this far past it.
    container.lineFragmentPadding = ProseLook.codePad
    layoutManager.addTextContainer(container)
    storage.addLayoutManager(layoutManager)

    let textView = LiveMarkdownNSTextView(frame: .zero, textContainer: container)

    textView.delegate = context.coordinator
    textView.isEditable = true
    textView.isSelectable = true
    textView.isRichText = true
    textView.importsGraphics = false
    textView.allowsUndo = true
    textView.drawsBackground = false
    textView.isVerticallyResizable = true
    textView.isHorizontallyResizable = false
    textView.autoresizingMask = [.width]
    textView.minSize = NSSize(width: 0, height: 0)
    textView.maxSize = NSSize(width: CGFloat.greatestFiniteMagnitude, height: CGFloat.greatestFiniteMagnitude)
    textView.isContinuousSpellCheckingEnabled = true
    textView.isAutomaticSpellingCorrectionEnabled = false
    textView.isAutomaticQuoteSubstitutionEnabled = false
    textView.isAutomaticDashSubstitutionEnabled = false
    textView.isAutomaticTextReplacementEnabled = false
    textView.isAutomaticDataDetectionEnabled = false
    textView.isAutomaticLinkDetectionEnabled = false
    textView.isGrammarCheckingEnabled = false
    textView.insertionPointColor = NSColor(Palette.text)

    let scroll = MarkdownTextScrollView()

    scroll.drawsBackground = false
    scroll.borderType = .noBorder
    scroll.hasVerticalScroller = true
    scroll.hasHorizontalScroller = false
    scroll.autohidesScrollers = true
    scroll.documentView = textView
    scroll.onLayout = { [weak coordinator = context.coordinator, weak textView] in
      guard let coordinator, let textView else { return }

      coordinator.measureHeight(textView)
    }

    context.coordinator.textView = textView
    context.coordinator.glyphDelegate = glyphDelegate
    context.coordinator.configure(textView, from: self)

    if !text.isEmpty {
      textView.string = text
      context.coordinator.restyle(textView)
    }

    return scroll
  }

  func updateNSView(_ scroll: NSScrollView, context: Context) {
    guard let textView = context.coordinator.textView else { return }

    context.coordinator.parent = self
    context.coordinator.takesTyping = context.environment.isEnabled
    context.coordinator.configure(textView, from: self)

    guard !textView.hasMarkedText() else { return context.coordinator.measureHeight(textView) }

    let selectionChanged = selectionRevision != context.coordinator.lastSelectionRevision

    if selectionChanged { context.coordinator.lastSelectionRevision = selectionRevision }

    if textView.string != text {
      let currentEnd = (text as NSString).length
      let targetSelection: NSRange

      if selectionChanged {
        let loc = min(max(selectionRange.location, 0), currentEnd)
        let len = min(max(selectionRange.length, 0), currentEnd - loc)

        targetSelection = NSRange(location: loc, length: len)
      } else if selectionRange.location <= currentEnd, NSMaxRange(selectionRange) <= currentEnd,
        selectionRange != textView.selectedRange()
      {
        targetSelection = selectionRange
      } else {
        targetSelection = NSRange(location: currentEnd, length: 0)
      }

      context.coordinator.syncingText = true
      textView.string = text
      // oxlint-disable-next-line visor/comments -- NSTextView registers no undo for a set string and keeps the old steps
      // The undo steps name ranges of the text just replaced, and AppKit raises on one past the new end.
      context.coordinator.history.removeAllActions()
      textView.setSelectedRange(targetSelection)
      context.coordinator.syncingText = false
    } else if selectionChanged {
      let currentEnd = (textView.string as NSString).length
      let loc = min(max(selectionRange.location, 0), currentEnd)
      let len = min(max(selectionRange.length, 0), currentEnd - loc)

      context.coordinator.syncingText = true
      textView.setSelectedRange(NSRange(location: loc, length: len))
      context.coordinator.syncingText = false
    }

    if caretRevision != context.coordinator.lastCaretRevision {
      context.coordinator.lastCaretRevision = caretRevision

      let end = (textView.string as NSString).length

      context.coordinator.syncingText = true
      textView.setSelectedRange(NSRange(location: end, length: 0))
      context.coordinator.syncingText = false
    }

    if let action = formatTrigger?.wrappedValue {
      Task { @MainActor in
        formatTrigger?.wrappedValue = nil
        textView.applyMarkdownFormat(action)
        context.coordinator.restyle(textView)
      }
    }

    context.coordinator.restyle(textView)
    context.coordinator.handleFocusRequests(textView, focus: focusRequest, blur: blurRequest)
    context.coordinator.measureHeight(textView)
  }

  @MainActor
  final class Coordinator: NSObject, NSTextViewDelegate {
    var parent: MarkdownTextViewRepresentable
    weak var textView: LiveMarkdownNSTextView?
    var glyphDelegate: MarkdownGlyphDelegate?
    let styler = MarkdownLiveStyler()
    // oxlint-disable-next-line visor/comments -- NSTextView's undo steps don't retain its text storage
    /// The editor's own undo steps. In the window's they outlive the editor, and undoing one then crashes.
    let history = UndoManager()
    var takesTyping = true
    var syncingText = false
    var reportedFocus = false
    var lastFocusRequest = 0
    var lastBlurRequest = 0
    var lastCaretRevision = 0
    var lastSelectionRevision = 0

    init(_ parent: MarkdownTextViewRepresentable) {
      self.parent = parent
    }

    func textView(_ textView: NSTextView, shouldChangeTextIn range: NSRange, replacementString: String?) -> Bool {
      takesTyping
    }

    func configure(_ textView: LiveMarkdownNSTextView, from view: MarkdownTextViewRepresentable) {
      let expectedInset = NSSize(
        width: max(0, view.inset.leading - ProseLook.codePad), height: view.inset.top)

      if textView.textContainerInset != expectedInset { textView.textContainerInset = expectedInset }

      textView.editorMode = view.mode
      textView.maxLength = view.maxLength
      textView.submitsOnReturn = view.submitsOnReturn
      textView.insertionPointColor = NSColor(Palette.text)
      textView.setAccessibilityLabel(view.accessibilityLabelText)
      textView.setAccessibilityPlaceholderValue(view.placeholder)

      if let id = view.accessibilityIdentifierText { textView.setAccessibilityIdentifier(id) }

      TextSelectionLook.apply(to: textView)
      textView.onShellTrigger = view.onShellTrigger
      textView.onMarkedText = view.onMarkedText
      textView.onPasteboardAttach = { [weak self] board in
        guard let intake = self?.parent.intake, ComposerPasteBridge.attaches(board, intake) else { return false }

        intake.take(board)

        return true
      }
      textView.onFocusChange = { [weak self] focused in
        guard let self else { return }

        self.reportedFocus = focused

        // oxlint-disable-next-line visor/comments -- a click that closes a popover makes AppKit focus the field and then what was clicked, before the first report has landed
        Task { @MainActor [weak self] in self?.parent.isFocused = focused }
      }
    }

    func restyle(_ textView: LiveMarkdownNSTextView) {
      styler.apply(
        to: textView, mode: parent.mode, baseSize: parent.baseSize, lineSpacing: parent.lineSpacing,
        commandToken: parent.commandToken, mentions: parent.mentions)
    }

    func handleFocusRequests(_ textView: LiveMarkdownNSTextView, focus: Int, blur: Int) {
      if focus != lastFocusRequest {
        lastFocusRequest = focus
        DispatchQueue.main.async {
          guard let window = textView.window, window.firstResponder !== textView else { return }

          window.makeFirstResponder(textView)
        }
      }

      if blur != lastBlurRequest {
        lastBlurRequest = blur
        DispatchQueue.main.async {
          guard let window = textView.window, window.firstResponder === textView else { return }

          window.makeFirstResponder(nil)
        }
      }
    }

    func measureHeight(_ textView: LiveMarkdownNSTextView) {
      guard let layoutManager = textView.layoutManager, let container = textView.textContainer else { return }

      let width = textView.bounds.width - textView.textContainerInset.width * 2

      if width > 1, abs(container.containerSize.width - width) > 0.5 {
        container.containerSize = CGSize(width: width, height: CGFloat.greatestFiniteMagnitude)
      }

      layoutManager.ensureLayout(for: container)

      let used = layoutManager.usedRect(for: container)
      let extra = layoutManager.extraLineFragmentRect
      let content = max(used.maxY, extra.maxY)
      let total = ceil(content + parent.inset.top + parent.inset.bottom)

      parent.onHeightChange(total)
    }

    func undoManager(for view: NSTextView) -> UndoManager? { history }

    func textDidChange(_ notification: Notification) {
      guard !syncingText, let textView = notification.object as? LiveMarkdownNSTextView else { return }

      let next = textView.string
      let range = textView.selectedRange()

      if parent.selectionRange != range { parent.selectionRange = range }

      if parent.text != next { parent.text = next }

      restyle(textView)
      measureHeight(textView)
      publishCaret(textView, range: range)
      parent.mentionTyping?.typed(in: textView)
    }

    func textViewDidChangeSelection(_ notification: Notification) {
      guard !syncingText, let textView = notification.object as? LiveMarkdownNSTextView else { return }

      restyle(textView)
      publishSelection(textView)
      parent.mentionTyping?.moved(in: textView)
    }

    func textView(_ textView: NSTextView, shouldSetSpellingState value: Int, range: NSRange) -> Int {
      styler.holdsMention(range) || MentionQuery.inToken(range, of: textView.string) ? 0 : value
    }

    func textView(
      _ textView: NSTextView, willChangeSelectionFromCharacterRange old: NSRange, toCharacterRange new: NSRange
    ) -> NSRange {
      switch NSApp.currentEvent?.type {
      case .leftMouseDown, .leftMouseDragged, .leftMouseUp: styler.landing(new)
      default: new
      }
    }

    private func publishSelection(_ textView: LiveMarkdownNSTextView) {
      let range = textView.selectedRange()

      if parent.selectionRange != range {
        Task { @MainActor [weak self] in self?.parent.selectionRange = range }
      }

      publishCaret(textView, range: range)
    }

    private func publishCaret(_ textView: LiveMarkdownNSTextView, range: NSRange) {
      if let onCaretAcross = parent.onCaretAcross, reportedFocus {
        let width = textView.bounds.width - (textView.textContainerInset.width + ProseLook.codePad) * 2

        if width > 0 {
          let index = String.Index(utf16Offset: min(range.location, textView.string.utf16.count), in: textView.string)
          let across = ComposerCaret.across(
            textView.string, caret: index, font: NSFont.systemFont(ofSize: parent.baseSize), width: width)

          onCaretAcross(across)
        }
      }
    }
  }
}

private final class MarkdownTextScrollView: NSScrollView {
  var onLayout: (() -> Void)?
  private var lastWidth: CGFloat = 0

  override var acceptsFirstResponder: Bool { true }

  override func becomeFirstResponder() -> Bool {
    guard let textView = documentView else { return false }

    return window?.makeFirstResponder(textView) ?? false
  }

  override func layout() {
    super.layout()

    if abs(bounds.width - lastWidth) > 0.5 {
      lastWidth = bounds.width
      Task { @MainActor [weak self] in self?.onLayout?() }
    }
  }
}
