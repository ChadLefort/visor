import AppKit
import VisorKit
import WebKit

@MainActor
final class KeyMonitor {
  static let shared = KeyMonitor()

  private var app: AppModel?
  private(set) var pressed: [KeyChord] = []
  private var motionReader = VimMotionReader()
  private var motionReset: Task<Void, Never>?
  private var synthesizing = false
  private var token: Any?
  private var pendingReset: Task<Void, Never>?

  private init() {}

  var commands: KeyCommands? { app.map { KeyCommands(app: $0) } }

  func start(_ app: AppModel) {
    self.app = app
    VimFocus.shared.start()

    guard token == nil else { return }

    token = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { [weak self] event in
      switch MainActor.assumeIsolated({ self?.heard(event) ?? .pass }) {
      case .pass: event
      case .take: nil
      case .press(let motion): motion.event(like: event)
      }
    }
  }

  enum Answer {
    case pass, take
    case press(KeyMotion)
  }

  static let groups: Set<String> = ["navigation", "leader", "scrolling"]
  private static let paneMoves: Set<String> = ["nav.pane-left", "nav.pane-right", "nav.pane-down", "nav.pane-up"]
  private static let history: Set<String> = ["leader.back", "leader.forward"]
  private static let fieldKeys = paneMoves.union(history)
  static func lands(_ id: String) -> Bool { paneMoves.contains(id) || id.hasPrefix("leader.go-") }

  private static let prefixWait = Duration.seconds(2)

  fileprivate func answer(_ event: NSEvent) -> Answer {
    if synthesizing { return .pass }

    if event.keyCode == 53, let dictation = Dictation.listening {
      reset()
      dictation.cancel()

      return .take
    }

    if VimGlide.shared.holds(event) || PaneStore.shared.canvas?.keyHold.takes(event) == true { return .take }

    if let taken = VimControls.shared.answer(event), taken { return .take }

    if SheetKeysView.keyed?.takes(event) == true { return .take }

    guard let raw = event.charactersIgnoringModifiers, !raw.isEmpty else { return .pass }

    if PictureLightbox.shared.isOpen, PictureLightbox.shared.handleKey(event) {
      reset()
      return .take
    }

    if PaneMap.shared.open, let window = event.window, PaneWindows.shared.holdsPanes(window),
      let chord = KeyChord(event)
    {
      reset()
      PaneMap.shared.press(chord)

      return .take
    }

    if let mapAnswer = handlePaneMapKey(event) { return mapAnswer }

    if let hosted = handleHostedEditorKey(event) { return hosted }

    if let sidebarAnswer = handleSidebarKey(event) { return sidebarAnswer }

    if PaneStore.shared.takesBrowserKey(event) || ExtensionBridge.shared.takesKey(event) {
      reset()
      return .take
    }

    if let textView = TextVim.shared.editableTextView(event.window?.firstResponder) {
      let answer = handleEditableText(event, in: textView)

      if case .pass = answer, leavesFocus(event) { return .take }

      return answer
    }

    if leavesFocus(event) {
      reset()
      return .take
    }

    if let window = event.window, window.isPopover {
      VimFocus.shared.keyboardActed(in: window, lift: true)
      return .pass
    }

    guard let commands, takesKeys(event), let chord = KeyChord(event) else {
      reset()
      VimFocus.shared.keyboardActed(in: event.window, lift: true)

      return .pass
    }

    let vim = commands.keyboard.preferences.vim
    let panes = PaneStore.shared.shown.panes.count > 1 && PaneStore.shared.keyed == nil

    guard vim || panes else {
      reset()
      VimFocus.shared.keyboardActed(in: event.window, lift: true)

      return scrolls(event) ? .take : .pass
    }

    if chord.key == "Escape", !pressed.isEmpty {
      reset()
      VimFocus.shared.keyboardActed(in: event.window, lift: true)

      return .take
    }

    if vim, event.window?.firstResponder is CodeEditorWebView {
      reset()
      VimFocus.shared.keyboardActed(in: event.window, lift: true)

      return .pass
    }

    if vim, pressed.isEmpty, let answer = answerPage(chord, in: event.window) { return answer }

    let web = webTypes(event.window?.firstResponder)

    if vim, !web, pressed.isEmpty, let answer = handleMotion(chord, event: event, commands: commands) { return answer }

    let answer = handleActions(chord, event: event, commands: commands, vim: vim, web: web)

    if case .pass = answer, scrolls(event) { return .take }

    return answer
  }

  private func scrolls(_ event: NSEvent) -> Bool {
    guard let motion = VimScroller.motion(for: event), scrollsApp(event.window?.firstResponder) else { return false }

    if PaneFocus.readUnclaimed(motion, count: 1, in: event.window) { return true }

    guard VimScroller.read(motion, in: event.window) else { return false }

    VimGlide.shared.arm(motion, for: event, in: event.window)

    return true
  }

  private func leavesFocus(_ event: NSEvent) -> Bool {
    guard Keyboard.shared.focusing, event.keyCode == 53, pressed.isEmpty,
      event.modifierFlags.intersection([.command, .option, .control, .shift]).isEmpty, let window = event.window,
      !window.isPopover, window.attachedSheet == nil, commands?.app.paletteOpen != true,
      !CodeFinderState.shared.isOpen, !Keyboard.shared.guideOpen
    else { return false }

    if commands?.conversationKeys?.dismissChecklist() != true { Keyboard.shared.focus(false) }

    return true
  }

  private func handlePaneMapKey(_ event: NSEvent) -> Answer? {
    guard let commands, !commands.app.signedOut, let window = event.window, TextVim.ownsWindow(window),
      let chord = KeyChord(event), commands.keyboard.preferences.keys.sequences("panes.map").contains([chord])
    else { return nil }

    let clearOverlay =
      !commands.app.paletteOpen && !CodeFinderState.shared.isOpen && !commands.keyboard.guideOpen
      && !PictureLightbox.shared.isOpen
      && commands.app.compose == nil && PaneStore.shared.closing == nil && window.attachedSheet == nil
      && window.childWindows?.contains(where: \.isVisible) != true
    let blockedPlain =
      !chord.held
      && (!clearOverlay || !PaneWindows.shared.holdsPanes(window) || typing(window.firstResponder)
        || inLiveTerminal(in: window))

    if blockedPlain {
      // oxlint-disable-next-line visor/comments -- NSMenu keyEquivalent can intercept bare backtick before keyDown
      // Deliver bare backtick directly to the active text view or terminal so the Panes menu never steals it.
      if let textView = TextVim.shared.editableTextView(window.firstResponder) {
        let result = handleEditableText(event, in: textView)

        if case .pass = result {
          synthesizing = true
          textView.keyDown(with: event)
          synthesizing = false
        }

        return .take
      }

      if let responder = window.firstResponder,
        responder is TerminalCanvas || responder is any TakesEveryKey || inWebView(responder)
      {
        synthesizing = true
        responder.keyDown(with: event)
        synthesizing = false
        return .take
      }

      return .take
    }

    guard PaneWindows.shared.holdsPanes(window), window.attachedSheet == nil,
      window.childWindows?.contains(where: \.isVisible) != true
    else { return nil }

    reset()
    VimFocus.shared.liftLanding()
    PaneMap.shared.show()

    return .take
  }

  private func handleEditableText(_ event: NSEvent, in textView: NSTextView) -> Answer {
    if textView.hasMarkedText() { return .pass }

    TextSelectionLook.apply(to: textView)

    if KeyCatcherView.route(.menu, event: event) {
      VimFocus.shared.keyboardActed(in: event.window, lift: true)
      return .take
    }

    if Keyboard.shared.preferences.vim {
      if let commands, TextVim.shared.isQuietNormal(for: textView), canPaneMove(from: event.window),
        let chord = KeyChord(event),
        let answer = handleNormalField(chord, event: event, in: textView, commands: commands)
      {
        return answer
      }

      reset()
      VimFocus.shared.keyboardActed(in: event.window, lift: true)

      if TextVim.shared.handle(event, in: textView) { return .take }

      if TextVim.shared.mode == .insert {
        if let markdown = textView as? LiveMarkdownNSTextView, markdown.handleFormattingShortcut(event) {
          return .take
        }

        if KeyCatcherView.route(.composer, event: event) { return .take }
      }

      return .pass
    }

    if let markdown = textView as? LiveMarkdownNSTextView, markdown.handleFormattingShortcut(event) { return .take }

    if KeyCatcherView.route(.composer, event: event) { return .take }

    return .pass
  }

  private func handleNormalField(
    _ chord: KeyChord, event: NSEvent, in textView: NSTextView, commands: KeyCommands
  )
    -> Answer?
  {
    guard TextVim.shared.registration(for: textView).leader,
      !commands.keyboard.leading.isEmpty || startsLeader(chord, commands: commands)
    else { return handleFieldKeys(chord, commands: commands) }

    let answer = handleActions(chord, event: event, commands: commands, vim: true, web: false)

    if case .take = answer { return .take }

    return nil
  }

  private func startsLeader(_ chord: KeyChord, commands: KeyCommands) -> Bool {
    guard chord.held || chord.key.count > 1 || !chord.key.allSatisfy(\.isLetter) else { return false }

    return KeyMap.actions.contains { action in
      action.group == "leader"
        && commands.keyboard.preferences.keys.sequences(action.id).contains { $0.count > 1 && $0.first == chord }
    }
  }

  private func handleFieldKeys(_ chord: KeyChord, commands: KeyCommands) -> Answer? {
    if chord.key == "Escape", !pressed.isEmpty {
      reset()
      return .take
    }

    let presses = pressed + [chord]
    let actions = KeyMap.actions.filter { Self.fieldKeys.contains($0.id) }
    let matching = actions.flatMap { action in
      commands.keyboard.preferences.keys.sequences(action.id)
        .filter { $0.starts(with: presses) }
        .map { (action: action, sequence: $0) }
    }
    .filter { Self.offered($0.action.id, by: commands) }
    let found = PaneKeys.scoped(matching, action: \.action, sequence: \.sequence)

    if found.contains(where: { $0.sequence.count > presses.count }) {
      pressed = presses
      schedulePrefixReset(leader: false)
      return .take
    }

    guard let match = found.first, let command = commands.command(match.action.id) else {
      if !pressed.isEmpty { reset() }

      return nil
    }

    reset()
    command.run()

    return .take
  }

  private func handleMotion(_ chord: KeyChord, event: NSEvent, commands: KeyCommands) -> Answer? {
    let press = VimPress(
      key: chord.key, control: chord.ctrl, option: chord.alt, command: chord.mod, shift: chord.shift,
      at: .seconds(event.timestamp))

    switch motionReader.read(press, keys: commands.keyboard.preferences.keys) {
    case .pending:
      VimFocus.shared.keyboardActed(in: event.window, lift: true)
      scheduleMotionReset()
      return .take
    case .motion(let hit):
      motionReset?.cancel()
      motionReset = nil
      VimFocus.shared.keyboardActed(in: event.window, lift: true)
      return perform(hit, like: event, in: event.window)
    case nil:
      motionReset?.cancel()
      motionReset = nil
      return nil
    }
  }

  private func handleActions(
    _ chord: KeyChord, event: NSEvent, commands: KeyCommands, vim: Bool, web: Bool
  ) -> Answer {
    let count = motionReader.unusedCount
    let presses = pressed + [chord]
    let actions = KeyMap.actions.filter {
      !web && vim ? Self.groups.contains($0.group) : Self.paneMoves.contains($0.id)
    }
    let matching = actions.flatMap { action in
      commands.keyboard.preferences.keys.sequences(action.id)
        .filter { $0.starts(with: presses) }
        .map { (action: action, sequence: $0) }
    }
    .filter { Self.offered($0.action.id, by: commands) }
    let found = PaneKeys.scoped(matching, action: \.action, sequence: \.sequence)

    if found.contains(where: { $0.sequence.count > presses.count }) {
      pressed = presses
      let leader = found.contains { $0.action.group == "leader" }
      commands.keyboard.leading = leader ? presses : []
      if leader { VimFocus.shared.keyboardActed(in: event.window, lift: true) }
      schedulePrefixReset(leader: leader)

      return .take
    }

    reset()

    guard let match = found.first, let command = commands.command(match.action.id) else {
      VimFocus.shared.keyboardActed(in: event.window, lift: true)
      return .pass
    }

    if !Self.lands(match.action.id) { VimFocus.shared.keyboardActed(in: event.window, lift: true) }

    switch command.doing {
    case .run: command.run()
    case .press(let motion):
      guard let scrolls = VimScroller.motion(motion) else { return .press(motion) }

      return perform(VimMotionKey(motion: scrolls, count: count), like: event, in: event.window)
    }

    return .take
  }

  // oxlint-disable-next-line visor/comments -- AppKit reads Ctrl+I as Tab
  /// Back and forward keep their keys with nowhere to go, as on the web, so AppKit never reads Ctrl+I as a Tab.
  private static func offered(_ id: String, by commands: KeyCommands) -> Bool {
    history.contains(id) || commands.command(id)?.enabled == true
  }

  private func perform(_ hit: VimMotionKey, like event: NSEvent, in window: NSWindow?) -> Answer {
    let steps = min(max(hit.count ?? 1, 1), 200)

    if PaneFocus.readUnclaimed(hit.motion, count: steps, in: window) { return .take }

    VimGlide.shared.arm(hit.motion, for: event, in: window)

    if VimScroller.read(hit.motion, count: steps, in: window) { return .take }

    switch hit.motion {
    case .halfDown, .halfUp:
      if let view = window?.firstResponder as? NSView, let scroll = enclosingScrollView(of: view) {
        _ = VimScroller.scroll(scroll, by: hit.motion, count: steps)
      }

      return .take
    case .center:
      centerSelection(in: window)
      return .take
    case .down, .up, .first, .last:
      if !(window?.firstResponder is any KeyedRows) { _ = PaneFocus.focusVisibleTable(in: window) }

      if hit.motion == .first || hit.motion == .last, let table = window?.firstResponder as? any KeyedRows {
        VimRows.jump(last: hit.motion == .last, in: table)
        return .take
      }

      return switch hit.motion {
      case .down: repeatMotion(.down, times: steps, like: event, in: window)
      case .up: repeatMotion(.up, times: steps, like: event, in: window)
      case .first: .press(.first)
      default: .press(.last)
      }
    case .left: return repeatMotion(.left, times: steps, like: event, in: window)
    case .right: return repeatMotion(.right, times: steps, like: event, in: window)
    case .pageDown: return repeatMotion(.pageDown, times: steps, like: event, in: window)
    case .pageUp: return repeatMotion(.pageUp, times: steps, like: event, in: window)
    }
  }

  private func repeatMotion(_ motion: KeyMotion, times: Int, like event: NSEvent, in window: NSWindow?) -> Answer {
    guard times > 1, let window else { return .press(motion) }

    synthesizing = true
    defer { synthesizing = false }

    for _ in 1..<times {
      if let extra = motion.event(like: event) { window.sendEvent(extra) }
    }

    return .press(motion)
  }

  private func schedulePrefixReset(leader: Bool) {
    pendingReset?.cancel()
    pendingReset =
      leader
      ? nil
      : Task { [weak self] in
        try? await Task.sleep(for: Self.prefixWait)

        if !Task.isCancelled { self?.reset() }
      }
  }

  private func scheduleMotionReset() {
    motionReset?.cancel()
    motionReset = Task { [weak self] in
      try? await Task.sleep(for: KeyBindings.sequenceWait)

      if !Task.isCancelled { self?.motionReader.reset() }
    }
  }

  func reset() {
    pendingReset?.cancel()
    pendingReset = nil
    motionReset?.cancel()
    motionReset = nil
    pressed = []
    motionReader.reset()
    if commands?.keyboard.leading.isEmpty == false { commands?.keyboard.leading = [] }
  }

  private func canPaneMove(from window: NSWindow?) -> Bool {
    guard let window, PaneWindows.shared.isMain(window) || BrowserFocus.editsAddress(in: window),
      window.attachedSheet == nil,
      window.childWindows?.contains(where: \.isVisible) != true, commands?.app.paletteOpen == false,
      !CodeFinderState.shared.isOpen, commands?.keyboard.guideOpen == false, !PictureLightbox.shared.isOpen,
      commands?.app.compose == nil,
      !PaneMap.shared.open, PaneStore.shared.closing == nil
    else { return false }

    return true
  }

  private func takesKeys(_ event: NSEvent) -> Bool {
    guard
      let window = event.window, PaneWindows.shared.holdsPanes(window), window.attachedSheet == nil,
      window.childWindows?.contains(where: \.isVisible) != true,
      !event.modifierFlags.contains(.command), commands?.app.paletteOpen == false,
      !CodeFinderState.shared.isOpen, commands?.keyboard.guideOpen == false, !PictureLightbox.shared.isOpen,
      commands?.app.compose == nil,
      !PaneMap.shared.open, PaneStore.shared.closing == nil
    else { return false }

    if inLiveTerminal(in: window) { return false }

    if inWebView(window.firstResponder) { return true }

    return !textInput(window.firstResponder)
  }

  private func inLiveTerminal(in window: NSWindow) -> Bool {
    PaneStore.shared.active.showsLiveTerminal && !PaneFocus.inSidebar(in: window) && !PaneFocus.inRail(in: window)
  }

  private func typing(_ responder: NSResponder?) -> Bool {
    if inWebView(responder) { return webTypes(responder) }

    if TextVim.shared.editableTextView(responder) != nil { return TextVim.shared.isTyping(responder) }

    return textInput(responder)
  }

  private func textInput(_ responder: NSResponder?) -> Bool {
    guard let view = responder as? NSView else { return false }

    if let text = view as? NSText { return text.isEditable }

    return view is any NSTextInputClient || view is any TakesEveryKey
      || (view as? NSTextField)?.isEditable == true
  }
}

extension KeyMonitor {
  fileprivate func centerSelection(in window: NSWindow?) {
    guard let table = window?.firstResponder as? any KeyedRows, table.selectedRow >= 0,
      let scroll = table.scrollAround
    else { return }

    let rect = table.pageRect(ofRow: table.selectedRow, in: scroll)
    let clip = scroll.contentView
    let targetY = max(0, rect.midY - clip.bounds.height / 2)

    clip.scroll(to: CGPoint(x: clip.bounds.origin.x, y: targetY))
    scroll.reflectScrolledClipView(clip)
  }

  fileprivate func enclosingScrollView(of view: NSView) -> NSScrollView? {
    if let scroll = view.scrollAround { return scroll }

    return findScrollView(in: view)
  }

  fileprivate func findScrollView(in view: NSView) -> NSScrollView? {
    if let scroll = view as? NSScrollView, !scroll.isHidden { return scroll }

    for child in view.subviews where !child.isHidden {
      if let found = findScrollView(in: child) { return found }
    }

    return nil
  }
}

extension KeyMonitor {
  fileprivate func heard(_ event: NSEvent) -> Answer {
    let answer = answer(event)
    let window = event.window

    if case .pass = answer {
      BrowserFocus.pressed(event, taken: false)
      BrowserFocus.keys(window?.firstResponder)?.passed()
      refreshMenus(for: event)
    } else {
      BrowserFocus.pressed(event, taken: true)
    }

    return answer
  }

  // oxlint-disable-next-line visor/comments -- SwiftUI refreshes a menu item's key and enabled state only when AppKit is about to open its menu
  /// A key a menu may own finds its item as the open menu would show it.
  private func refreshMenus(for event: NSEvent) {
    guard !event.modifierFlags.isDisjoint(with: [.command, .control]) else { return }

    for menu in NSApp.mainMenu?.items.compactMap(\.submenu) ?? [] { menu.delegate?.menuNeedsUpdate?(menu) }
  }

  fileprivate func answerPage(_ chord: KeyChord, in window: NSWindow?) -> Answer? {
    guard let answer = BrowserFocus.keys(window?.firstResponder)?.answer(chord) else { return nil }

    reset()
    VimFocus.shared.keyboardActed(in: window, lift: true)

    return answer == .take ? .take : .pass
  }

  fileprivate func webTypes(_ responder: NSResponder?) -> Bool {
    inWebView(responder) && !(responder is DiffWebView) && !onInlinePage(responder)
      && BrowserFocus.keys(responder)?.state.scrolls != true
  }

  fileprivate func scrollsApp(_ responder: NSResponder?) -> Bool { !inWebView(responder) || onInlinePage(responder) }

  private func onInlinePage(_ responder: NSResponder?) -> Bool { (responder as? InlineWebView)?.holdsFocus == false }

  fileprivate func inWebView(_ responder: NSResponder?) -> Bool {
    var ancestor = responder as? NSView

    while let next = ancestor {
      if next is WKWebView || next is BrowserTabHost { return true }

      ancestor = next.superview
    }

    return false
  }

  // oxlint-disable-next-line visor/comments -- NSMenu.performKeyEquivalent delays dispatch with menu-bar highlight and validation
  /// Handles the sidebar shortcut directly on keyDown so toggling skips menu-bar flash and validation delay.
  fileprivate func handleSidebarKey(_ event: NSEvent) -> Answer? {
    guard let commands, !commands.app.signedOut,
      !commands.app.localBackend.starting, !commands.app.localBackend.stopped,
      commands.app.localBackend.failure == nil,
      let window = event.window ?? (NSApp.isActive ? nil : PaneWindows.main), window.isVisible,
      TextVim.ownsWindow(window),
      !window.isPopover, window.attachedSheet == nil,
      window.childWindows?.contains(where: \.isVisible) != true,
      let chord = KeyChord(event), chord.held, pressed.isEmpty,
      commands.keyboard.preferences.keys.sequences("app.sidebar").contains([chord])
    else { return nil }

    if let markdown = window.firstResponder as? LiveMarkdownNSTextView,
      !commands.keyboard.preferences.vim || TextVim.shared.mode == .insert,
      markdown.willHandleFormattingShortcut(event)
    {
      return nil
    }

    reset()
    VimFocus.shared.liftLanding()
    commands.keyboard.toggleSidebar()

    return .take
  }
}

extension KeyMotion {
  nonisolated private var key: (code: UInt16, character: Int) {
    switch self {
    case .down: (125, NSDownArrowFunctionKey)
    case .up: (126, NSUpArrowFunctionKey)
    case .left: (123, NSLeftArrowFunctionKey)
    case .right: (124, NSRightArrowFunctionKey)
    case .first: (115, NSHomeFunctionKey)
    case .last: (119, NSEndFunctionKey)
    case .pageDown: (121, NSPageDownFunctionKey)
    case .pageUp: (116, NSPageUpFunctionKey)
    }
  }

  nonisolated func event(like press: NSEvent) -> NSEvent? {
    let typed = UnicodeScalar(UInt16(key.character)).map { String(Character($0)) } ?? ""

    return NSEvent.keyEvent(
      with: .keyDown, location: press.locationInWindow, modifierFlags: [.function, .numericPad],
      timestamp: press.timestamp, windowNumber: press.windowNumber, context: nil, characters: typed,
      charactersIgnoringModifiers: typed, isARepeat: press.isARepeat, keyCode: key.code)
  }
}
