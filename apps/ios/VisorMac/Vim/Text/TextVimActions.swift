import AppKit
import VisorKit

extension TextVim {
  func handleComposerSpecials(
    _ event: NSEvent, in textView: NSTextView, session: inout Session, owner: NSObject, reg: TextVimRegistration
  ) -> Bool? {
    let flags = event.modifierFlags.intersection([.command, .option, .control, .shift])
    let keys = Keyboard.shared.preferences.keys

    if let chord = KeyChord(event) {
      if let onStopShell = reg.onStopShell, keys.sequences("edit.stop-command").contains([chord]) {
        onStopShell()

        return true
      }

      if let onStash = reg.onStash, keys.sequences("edit.stash").contains([chord]) {
        onStash()

        return true
      }
    }

    guard let send = reg.onSend else { return nil }

    if session.mode == .insert, event.specialKey == .carriageReturn || event.specialKey == .enter, flags == .shift {
      if !reg.shell, let markdown = textView as? LiveMarkdownNSTextView, markdown.handleMarkupNewline() {
        return true
      }

      textView.insertNewlineIgnoringFieldEditor(nil)

      return true
    }

    if let chord = KeyChord(event),
      let matched = keys.sequences("edit.send").first(where: { $0 == [chord] })?.first
    {
      if matched.held || session.mode == .insert || session.mode == .normal {
        if reg.canSend?() == true {
          send()
          resetToInsert(in: textView)
        }

        return true
      }
    }

    if session.mode == .normal, session.pending.isEmpty {
      if flags == .control, let letter = event.charactersIgnoringModifiers?.lowercased(), let scroll = reg.onScroll {
        let motion: VimMotion? =
          switch letter {
          case "d": .halfDown
          case "u": .halfUp
          case "f": .pageDown
          case "b": .pageUp
          default: nil
          }

        if let motion {
          scroll(motion)
          return true
        }
      }

      if event.keyCode == 53, flags.isEmpty, let leave = reg.onLeave {
        leave()
        return true
      }
    }

    return nil
  }

  func handleMultiline(
    _ key: String, in textView: NSTextView, session: inout Session, owner: NSObject, reg: TextVimRegistration
  ) -> Bool? {
    guard reg.multiline, session.mode != .insert else { return nil }

    let text = textView.string
    let state = currentState(text: text, textView: textView, session: session)

    guard let result = MultilineVim.press(key, on: state, memory: &session.multiline) else { return nil }

    commit(
      result.state, action: result.action, before: Snapshot(text: text, cursor: state.cursor), in: textView,
      session: &session, owner: owner, reg: reg)

    return result.claim
  }

  func applyEngine(
    _ key: String, in textView: NSTextView, session: inout Session, owner: NSObject, reg: TextVimRegistration
  ) -> Bool {
    let text = textView.string
    let state = currentState(text: text, textView: textView, session: session)

    guard let result = PromptVim.press(key, on: state, kind: reg.kind) else { return false }

    commit(
      result.state, action: result.action, before: Snapshot(text: text, cursor: state.cursor), in: textView,
      session: &session, owner: owner, reg: reg)

    return result.claim
  }

  func handleClipboard(
    _ event: NSEvent, in textView: NSTextView, session: inout Session, owner: NSObject, reg: TextVimRegistration
  ) -> Bool? {
    let flags = event.modifierFlags.intersection([.command, .option, .control, .shift])

    guard flags == .command, session.mode != .insert, let letter = event.charactersIgnoringModifiers?.lowercased()
    else {
      return nil
    }

    if letter == "v" {
      if reg.onSend != nil, let intake = ComposerPasteBridge.intake(in: textView.window),
        ComposerPasteBridge.attaches(.general, intake)
      {
        intake.take(.general)
        return true
      }

      paste(in: textView, session: &session, owner: owner, multiline: reg.multiline)
      return true
    }

    if letter == "x" {
      if session.mode.isVisual { cutVisual(in: textView, session: &session, owner: owner, multiline: reg.multiline) }

      return true
    }

    return nil
  }

  func travel(
    undo: Bool, before: Snapshot, in textView: NSTextView, session: inout Session, owner: NSObject
  ) {
    let target: Snapshot?

    if undo {
      target = session.undo.popLast()
      if target != nil { session.redo.append(before) }
    } else {
      target = session.redo.popLast()
      if target != nil { session.undo.append(before) }
    }

    guard let target else { return }

    let clamped = max(0, min(target.cursor, (target.text as NSString).length - 1))

    session.cursor = clamped
    session.mode = .normal
    session.pending = ""
    session.anchor = nil
    sessions[ObjectIdentifier(owner)] = session
    replaceText(in: textView, with: target.text)
    publish(session, owner: owner, editor: textView)
    applySelection(
      PromptVim.selection(of: PromptState(text: target.text, cursor: clamped, mode: .normal)), to: textView)
  }

  static func keyName(for event: NSEvent) -> String? {
    let flags = event.modifierFlags.intersection([.command, .option, .control])

    if flags.contains(.command) || flags.contains(.option) { return nil }

    let names = PromptVim.keyNames

    if flags.contains(.control) {
      guard let raw = event.charactersIgnoringModifiers, raw.count == 1 else { return nil }

      return "<C-\(raw.lowercased())>"
    }

    if event.keyCode == 53 { return names.escape }

    switch event.specialKey {
    case .carriageReturn, .enter: return names.enter
    case .backspace, .delete: return names.backspace
    case .downArrow: return names.down
    case .upArrow: return names.up
    case .leftArrow: return names.left
    case .rightArrow: return names.right
    default: break
    }

    guard let typed = event.characters, typed.count == 1, let scalar = typed.unicodeScalars.first else { return nil }

    if scalar.value == 0x7F { return names.backspace }

    if scalar.value == 0x1B { return names.escape }

    if scalar.value == 0x0D || scalar.value == 0x03 { return names.enter }

    if (0xF700...0xF8FF).contains(scalar.value) { return nil }

    return typed
  }

  private func paste(in textView: NSTextView, session: inout Session, owner: NSObject, multiline: Bool) {
    guard var pasted = NSPasteboard.general.string(forType: .string), !pasted.isEmpty else { return }

    if !multiline {
      pasted = pasted.replacingOccurrences(of: "\r\n", with: " ").replacingOccurrences(of: "\n", with: " ")
        .replacingOccurrences(of: "\r", with: " ")
    }

    let text = textView.string
    let units = Array(text.utf16)
    let state = PromptState(
      text: text, cursor: min(session.cursor, units.count), mode: session.mode, pending: "", anchor: session.anchor)
    let visual =
      session.mode.isVisual
      ? (multiline ? MultilineVim.selection(of: state) : PromptVim.selection(of: state))
      : nil
    let range = (from: visual?.from ?? state.cursor, to: visual?.to ?? state.cursor)
    let before = Snapshot(text: text, cursor: state.cursor)
    let nextUnits = Array(units[..<range.from]) + Array(pasted.utf16) + Array(units[range.to...])
    let nextText = String(decoding: nextUnits, as: UTF16.self)
    let nextCursor = max(0, range.from + pasted.utf16.count - 1)

    session.undo.append(before)
    session.redo = []
    session.mode = .normal
    session.pending = ""
    session.anchor = nil
    session.cursor = min(nextCursor, max(0, nextUnits.count - 1))
    sessions[ObjectIdentifier(owner)] = session
    replaceText(in: textView, with: nextText)
    publish(session, owner: owner, editor: textView)
    applySelection(
      PromptVim.selection(of: PromptState(text: nextText, cursor: session.cursor, mode: .normal)), to: textView)
  }

  private func cutVisual(in textView: NSTextView, session: inout Session, owner: NSObject, multiline: Bool) {
    let text = textView.string
    let units = Array(text.utf16)
    let state = PromptState(
      text: text, cursor: min(session.cursor, units.count), mode: session.mode, pending: "", anchor: session.anchor)
    let range = multiline ? MultilineVim.selection(of: state) : PromptVim.selection(of: state)

    guard range.from < range.to else { return }

    Clipboard.copy(String(decoding: units[range.from..<range.to], as: UTF16.self))
    session.undo.append(Snapshot(text: text, cursor: state.cursor))
    session.redo = []

    let nextUnits = Array(units[..<range.from]) + Array(units[range.to...])
    let nextText = String(decoding: nextUnits, as: UTF16.self)

    session.mode = .normal
    session.pending = ""
    session.anchor = nil
    session.cursor = max(0, min(range.from, nextUnits.count - 1))
    sessions[ObjectIdentifier(owner)] = session
    replaceText(in: textView, with: nextText)
    publish(session, owner: owner, editor: textView)
    applySelection(
      PromptVim.selection(of: PromptState(text: nextText, cursor: session.cursor, mode: .normal)), to: textView)
  }
}

enum ComposerPasteBridge {
  static var lookup: ((NSWindow?) -> ComposerIntake?)?

  static func intake(in window: NSWindow?) -> ComposerIntake? { lookup?(window) }

  // oxlint-disable-next-line visor/comments -- apps often put an image of copied text on the pasteboard too
  // Copied text stays text, though apps often copy a picture of it too; copied files attach.
  static func attaches(_ board: NSPasteboard, _ intake: ComposerIntake) -> Bool {
    guard intake.accepts(board) else { return false }

    return board.canReadObject(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true])
      || board.string(forType: .string) == nil
  }
}
