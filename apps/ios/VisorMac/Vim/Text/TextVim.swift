import AppKit
import Observation
import VisorKit

@Observable
final class TextVim {
  static let shared = TextVim()

  private(set) var activeOwnerID: ObjectIdentifier?
  private(set) var activeEditorID: ObjectIdentifier?
  private(set) var mode: PromptMode = .insert
  private(set) var pending = ""
  private(set) var activeWindowID: Int?
  private(set) var isStyledBySwiftUI = false
  private(set) var activeIsPicker = false
  @ObservationIgnored weak var activeTextView: NSTextView?

  struct Snapshot {
    let text: String
    let cursor: Int
  }

  struct Session {
    var cursor = 0
    var mode: PromptMode = .insert
    var pending = ""
    var anchor: Int?
    var undo: [Snapshot] = []
    var redo: [Snapshot] = []
    var insertStart: Snapshot?
  }

  @ObservationIgnored var sessions: [ObjectIdentifier: Session] = [:]
  @ObservationIgnored private var leaveReader = LeaveSequenceReader()
  @ObservationIgnored private var anchors: [WeakAnchor] = []
  @ObservationIgnored private var applyingSelection = false
  @ObservationIgnored private var landingNormal = false

  private struct WeakAnchor {
    weak var view: TextVimAnchorView?
  }

  private init() {}

  func registerAnchor(_ anchor: TextVimAnchorView) {
    anchors.removeAll { $0.view == nil || $0.view === anchor }
    anchors.append(WeakAnchor(view: anchor))
  }

  func unregisterAnchor(_ anchor: TextVimAnchorView) {
    anchors.removeAll { $0.view == nil || $0.view === anchor }
  }

  func isQuietNormal(for responder: NSResponder?) -> Bool {
    guard Keyboard.shared.preferences.vim, let textView = editableTextView(responder) else { return false }

    syncFocus(textView, in: textView.window)

    return activeEditorID == ObjectIdentifier(textView) && mode == .normal && pending.isEmpty
  }

  func isTyping(_ responder: NSResponder?) -> Bool {
    guard let textView = editableTextView(responder) else { return false }

    guard Keyboard.shared.preferences.vim else { return true }

    syncFocus(textView, in: textView.window)

    return mode != .normal || !pending.isEmpty
  }

  func prepareLandingNormal() { landingNormal = true }

  func resetToInsert(in textView: NSTextView? = nil) {
    let target = textView ?? activeTextView

    guard let target else { return }

    let owner = ownerObject(of: target)
    let id = ObjectIdentifier(owner)
    var session = sessions[id] ?? Session()
    let end = (target.string as NSString).length

    session.mode = .insert
    session.pending = ""
    session.anchor = nil
    session.cursor = end
    session.insertStart = Snapshot(text: target.string, cursor: end)
    sessions[id] = session
    leaveReader.reset()
    publish(session, owner: owner, editor: target)
    applyRange(from: end, to: end, to: target)
  }

  func detach() {
    leaveReader.reset()
    activeOwnerID = nil
    activeEditorID = nil
    activeTextView = nil
    activeWindowID = nil
    isStyledBySwiftUI = false
    activeIsPicker = false
    mode = .insert
    pending = ""
  }

  func didEndEditing(_ object: NSView?) {
    guard let object else { return }

    let id = ObjectIdentifier(object)

    if activeOwnerID == id || activeEditorID == id { detach() }
  }

  func syncFocus(_ responder: NSResponder?, in window: NSWindow?) {
    if let editing = editableTextView(responder) { TextSelectionLook.apply(to: editing) }

    guard Keyboard.shared.preferences.vim, let textView = editableTextView(responder) else {
      if activeEditorID != nil { detach() }

      return
    }

    let owner = ownerObject(of: textView)
    let ownerID = ObjectIdentifier(owner)
    let editorID = ObjectIdentifier(textView)

    guard ownerID != activeOwnerID || editorID != activeEditorID else {
      if activeWindowID != window?.windowNumber { activeWindowID = window?.windowNumber }

      return
    }

    let land = landingNormal

    landingNormal = false
    leaveReader.reset()

    let length = (textView.string as NSString).length
    let caret = min(textView.selectedRange().location, length)
    var session = sessions[ownerID] ?? Session()

    if land {
      session.mode = .normal
      session.pending = ""
      session.anchor = nil
      session.cursor = max(0, min(caret - 1, length - 1))
      session.insertStart = nil
    } else {
      session.mode = .insert
      session.pending = ""
      session.anchor = nil
      session.cursor = caret
      session.insertStart = Snapshot(text: textView.string, cursor: caret)
    }

    sessions[ownerID] = session
    publish(session, owner: owner, editor: textView)

    if session.mode != .insert {
      let state = PromptState(
        text: textView.string, cursor: session.cursor, mode: session.mode, pending: "", anchor: session.anchor)

      applySelection(PromptVim.selection(of: state), to: textView)
    }
  }

  func selectionDidChange(in textView: NSTextView) {
    guard editableTextView(textView) != nil else { return }

    TextSelectionLook.apply(to: textView)

    guard !applyingSelection, Keyboard.shared.preferences.vim, activeEditorID == ObjectIdentifier(textView) else {
      return
    }

    let owner = ownerObject(of: textView)
    let id = ObjectIdentifier(owner)

    guard var session = sessions[id], session.mode == .insert else { return }

    session.cursor = textView.selectedRange().location
    sessions[id] = session
  }

  func handle(_ event: NSEvent, in textView: NSTextView) -> Bool {
    guard Keyboard.shared.preferences.vim, editableTextView(textView) != nil, !textView.hasMarkedText() else {
      return false
    }

    guard event.type == .keyDown, let raw = event.charactersIgnoringModifiers, !raw.isEmpty else { return false }

    syncFocus(textView, in: textView.window)

    let owner = ownerObject(of: textView)
    let id = ObjectIdentifier(owner)
    let reg = registration(for: textView)
    var session = sessions[id] ?? Session()

    if let handled = handleClipboard(event, in: textView, session: &session, owner: owner, reg: reg) { return handled }

    if let handled = handleComposerSpecials(event, in: textView, session: &session, owner: owner, reg: reg) {
      return handled
    }

    if session.mode == .insert {
      if handleLeaveSequence(event, in: textView, session: &session, owner: owner, reg: reg) { return true }
    }

    guard let key = Self.keyName(for: event) else {
      leaveReader.reset()
      return false
    }

    if let handled = handleMultiline(key, in: textView, session: &session, owner: owner, reg: reg) { return handled }

    return applyEngine(key, in: textView, session: &session, owner: owner, reg: reg)
  }

  func registration(for textView: NSTextView) -> TextVimRegistration {
    anchors.removeAll { $0.view == nil }

    let start = styledContainer(for: textView) ?? textView
    var node: NSView? = start

    while let view = node {
      if let found = anchors.last(where: { $0.view?.superview === view })?.view { return found.registration }

      node = view.superview
    }

    if let window = start.window {
      let frame = start.convert(start.bounds, to: nil)
      let center = CGPoint(x: frame.midX, y: frame.midY)
      let hits = anchors.compactMap { entry -> (reg: TextVimRegistration, size: CGFloat)? in
        guard let anchor = entry.view, anchor.window === window, !anchor.isHiddenOrHasHiddenAncestor else { return nil }

        let box = anchor.convert(anchor.bounds, to: nil)

        guard !box.isEmpty, box.insetBy(dx: -6, dy: -6).contains(center) else { return nil }

        return (anchor.registration, box.width * box.height)
      }

      if let best = hits.min(by: { $0.size < $1.size }) { return best.reg }
    }

    return TextVimRegistration(multiline: !textView.isFieldEditor, styled: false)
  }

  func styledContainer(for textView: NSTextView) -> NSView? {
    if textView.isFieldEditor, let field = textView.delegate as? NSView { return field }

    if let scroll = textView.enclosingScrollView { return scroll }

    return textView
  }

  static func ownsWindow(_ window: NSWindow) -> Bool {
    guard !isSystemWindow(window) else { return false }

    if PaneWindows.shared.holdsPanes(window) { return true }

    if let sheetParent = window.sheetParent {
      return ownsWindow(sheetParent) && containsHostingView(window.contentView, depth: 0)
    }

    if let parent = window.parent {
      return ownsWindow(parent) && containsHostingView(window.contentView, depth: 0)
    }

    let name = NSStringFromClass(type(of: window))

    return name.contains("MenuBarExtra") && containsHostingView(window.contentView, depth: 0)
  }

  func editableTextView(_ responder: NSResponder?) -> NSTextView? {
    guard let textView = responder as? NSTextView, textView.isEditable, !(textView.delegate is NSSecureTextField),
      let window = textView.window, Self.ownsWindow(window)
    else {
      return nil
    }

    let anchor = styledContainer(for: textView) ?? textView

    guard Self.hasHostingAncestor(anchor) else { return nil }

    return textView
  }

  private static func isSystemWindow(_ window: NSWindow) -> Bool {
    if window is NSSavePanel || window is NSFontPanel || window is NSColorPanel { return true }

    let name = NSStringFromClass(type(of: window))

    if name.contains("Menu") && !name.contains("MenuBarExtra") { return true }

    return name.contains("Alert") || name.contains("ViewService") || name.contains("Remote")
  }

  private static func hasHostingAncestor(_ view: NSView) -> Bool {
    var current: NSView? = view

    while let node = current {
      if NSStringFromClass(type(of: node)).contains("Hosting") { return true }

      current = node.superview
    }

    return false
  }

  private static func containsHostingView(_ view: NSView?, depth: Int) -> Bool {
    guard let view, depth < 4 else { return false }

    if NSStringFromClass(type(of: view)).contains("Hosting") { return true }

    return view.subviews.contains { containsHostingView($0, depth: depth + 1) }
  }

  private func ownerObject(of textView: NSTextView) -> NSObject {
    if textView.isFieldEditor, let owner = textView.delegate as? NSObject { return owner }

    return textView
  }

  func publish(_ session: Session, owner: NSObject, editor: NSTextView) {
    activeOwnerID = ObjectIdentifier(owner)
    activeEditorID = ObjectIdentifier(editor)
    activeTextView = editor
    let reg = registration(for: editor)

    activeWindowID = editor.window?.windowNumber
    isStyledBySwiftUI = reg.styled
    activeIsPicker = reg.kind == .picker
    mode = session.mode
    pending = session.pending
    VimFocus.shared.bump()
  }

  private func handleComposerSpecials(
    _ event: NSEvent, in textView: NSTextView, session: inout Session, owner: NSObject, reg: TextVimRegistration
  ) -> Bool? {
    guard let send = reg.onSend else { return nil }

    let flags = event.modifierFlags.intersection([.command, .option, .control, .shift])

    if session.mode == .insert, event.specialKey == .carriageReturn || event.specialKey == .enter, flags == .shift {
      textView.insertNewlineIgnoringFieldEditor(nil)
      return true
    }

    if let chord = KeyChord(event),
      let matched = Keyboard.shared.preferences.keys.sequences("edit.send").first(where: { $0 == [chord] })?.first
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

  private func handleLeaveSequence(
    _ event: NSEvent, in textView: NSTextView, session: inout Session, owner: NSObject, reg: TextVimRegistration
  ) -> Bool {
    guard let chord = KeyChord(event) else {
      leaveReader.reset()
      return false
    }

    guard let takeBack = leaveReader.read(chord, at: event.timestamp, keys: Keyboard.shared.preferences.keys) else {
      return false
    }

    let text = textView.string
    let units = Array(text.utf16)
    let caret = min(textView.selectedRange().location, units.count)
    let from = max(0, caret - takeBack)

    if from < caret {
      let trimmed = String(decoding: Array(units[..<from]) + Array(units[caret...]), as: UTF16.self)

      replaceText(in: textView, with: trimmed)
      applyRange(from: from, to: from, to: textView)
    }

    return applyEngine(PromptVim.keyNames.escape, in: textView, session: &session, owner: owner, reg: reg)
  }

  private func handleMultiline(
    _ key: String, in textView: NSTextView, session: inout Session, owner: NSObject, reg: TextVimRegistration
  ) -> Bool? {
    guard reg.multiline, session.mode != .insert else { return nil }

    let text = textView.string
    let state = currentState(text: text, textView: textView, session: session)

    if session.mode == .normal, session.pending.isEmpty, key == "o" || key == "O" {
      let next = TextVimMultiline.openLine(in: state, above: key == "O")

      commit(
        next, action: nil, before: Snapshot(text: text, cursor: state.cursor), in: textView, session: &session,
        owner: owner, reg: reg)
      return true
    }

    let keys = PromptVim.keyNames

    if key == "j" || key == keys.down || key == "k" || key == keys.up,
      session.pending.isEmpty || session.pending.allSatisfy(\.isNumber)
    {
      let steps = max(1, Int(session.pending) ?? 1)
      let down = key == "j" || key == keys.down

      if let next = TextVimMultiline.moveVertical(in: state, down: down, steps: steps) {
        commit(
          next, action: nil, before: Snapshot(text: text, cursor: state.cursor), in: textView, session: &session,
          owner: owner, reg: reg)
        return true
      }
    }

    return nil
  }

  private func applyEngine(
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

  private func currentState(text: String, textView: NSTextView, session: Session) -> PromptState {
    let length = (text as NSString).length
    let cursor = min(length, session.mode == .insert ? textView.selectedRange().location : session.cursor)

    return PromptState(
      text: text, cursor: cursor, mode: session.mode, pending: session.pending, anchor: session.anchor)
  }

  private func commit(
    _ next: PromptState, action: PromptAction?, before: Snapshot, in textView: NSTextView, session: inout Session,
    owner: NSObject, reg: TextVimRegistration
  ) {
    let wasInsert = session.mode == .insert

    if wasInsert, next.mode != .insert, let start = session.insertStart, start.text != before.text {
      session.undo.append(start)
      session.redo = []
      session.insertStart = nil
    } else if next.text != before.text || (!wasInsert && next.mode == .insert) {
      session.undo.append(before)
      session.redo = []

      if next.mode == .insert { session.insertStart = Snapshot(text: next.text, cursor: next.cursor) }
    }

    session.cursor = next.cursor
    session.mode = next.mode
    session.pending = next.pending
    session.anchor = next.anchor

    if next.text != before.text { replaceText(in: textView, with: next.text) }

    sessions[ObjectIdentifier(owner)] = session
    publish(session, owner: owner, editor: textView)
    applySelection(PromptVim.selection(of: next), to: textView)

    guard let action else { return }

    switch action {
    case .undo: travel(undo: true, before: before, in: textView, session: &session, owner: owner)
    case .redo: travel(undo: false, before: before, in: textView, session: &session, owner: owner)
    case .yank(let yanked): Clipboard.copy(yanked)
    case .move(let move, let count): reg.onPickerMove?(move, count)
    case .close: reg.onPickerClose?()
    }
  }

  func replaceText(in textView: NSTextView, with next: String) {
    let full = NSRange(location: 0, length: (textView.string as NSString).length)

    if textView.shouldChangeText(in: full, replacementString: next) {
      textView.textStorage?.replaceCharacters(in: full, with: next)
      textView.didChangeText()
    }
  }

  func applySelection(_ selection: PromptSelection, to textView: NSTextView) {
    applyRange(from: selection.from, to: selection.to, to: textView)
  }

  func applyRange(from rawFrom: Int, to rawTo: Int, to textView: NSTextView) {
    let length = (textView.string as NSString).length
    let from = min(max(rawFrom, 0), length)
    let to = min(max(rawTo, from), length)

    TextSelectionLook.apply(to: textView)
    applyingSelection = true
    textView.setSelectedRange(NSRange(location: from, length: to - from))
    applyingSelection = false
  }
}
