import AppKit
import SwiftUI

struct BrowserAddressTextField: NSViewRepresentable {
  @Binding var text: String
  @Binding var focused: Bool
  let placeholder: String
  var size: CGFloat = 13
  let selectAllToken: Int
  let keepFocusToken: Int
  let onEdit: () -> Void
  let onMoveUp: () -> Bool
  let onMoveDown: () -> Bool
  let onSubmit: () -> Void
  let onCancel: () -> Void
  let onTabComplete: () -> Bool

  func makeCoordinator() -> Coordinator { Coordinator(parent: self) }

  func makeNSView(context: Context) -> NSTextField {
    let field = NSTextField()

    field.isBordered = false
    field.drawsBackground = false
    field.focusRingType = .none
    field.font = .systemFont(ofSize: size)
    field.placeholderString = placeholder
    field.contentType = .URL
    field.lineBreakMode = .byTruncatingTail
    field.usesSingleLineMode = true
    field.cell?.isScrollable = true
    field.cell?.wraps = false
    field.delegate = context.coordinator
    field.stringValue = text
    field.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
    field.setContentHuggingPriority(.defaultLow, for: .horizontal)

    return field
  }

  func updateNSView(_ field: NSTextField, context: Context) {
    context.coordinator.parent = self
    field.textColor = NSColor(Palette.text)

    if field.stringValue != text {
      context.coordinator.updating = true
      field.stringValue = text
      context.coordinator.updating = false
    }

    if focused, context.coordinator.lastSelectAllToken != selectAllToken {
      context.coordinator.lastSelectAllToken = selectAllToken
      focusAndSelectAll(field)
    } else if focused, context.coordinator.lastKeepFocusToken != keepFocusToken {
      context.coordinator.lastKeepFocusToken = keepFocusToken
      restoreFocusWithoutSelecting(field)
    } else if !focused, let window = field.window, isEditing(field, in: window) {
      window.makeFirstResponder(nil)
    }
  }

  private func focusAndSelectAll(_ field: NSTextField) {
    DispatchQueue.main.async {
      guard let window = field.window else { return }

      if !isEditing(field, in: window) { window.makeFirstResponder(field) }

      field.currentEditor()?.selectAll(nil)
    }
  }

  private func restoreFocusWithoutSelecting(_ field: NSTextField) {
    DispatchQueue.main.async {
      guard let window = field.window, !isEditing(field, in: window) else { return }

      let selection = field.currentEditor()?.selectedRange
      window.makeKey()
      window.makeFirstResponder(field)

      if let editor = field.currentEditor() {
        let end = NSRange(location: (field.stringValue as NSString).length, length: 0)
        editor.selectedRange = selection ?? end
      }
    }
  }

  private func isEditing(_ field: NSTextField, in window: NSWindow) -> Bool {
    guard let editor = field.currentEditor() else { return false }

    return window.firstResponder === editor || window.firstResponder === field
  }

  final class Coordinator: NSObject, NSTextFieldDelegate {
    var parent: BrowserAddressTextField
    var updating = false
    var lastSelectAllToken = -1
    var lastKeepFocusToken = -1

    init(parent: BrowserAddressTextField) {
      self.parent = parent
    }

    func controlTextDidChange(_ notification: Notification) {
      guard !updating, let field = notification.object as? NSTextField else { return }

      parent.text = field.stringValue
      parent.onEdit()
    }

    func controlTextDidEndEditing(_ notification: Notification) {
      guard !updating else { return }

      let movement = notification.userInfo?["NSTextMovement"] as? Int
      if movement == NSReturnTextMovement { return }

      DispatchQueue.main.async { [weak self] in
        guard let self else { return }

        if let field = notification.object as? NSTextField,
          let window = field.window,
          window.attachedSheet != nil || (window.childWindows?.isEmpty == false && !window.isKeyWindow)
        {
          return
        }

        if self.parent.focused { self.parent.focused = false }
      }
    }

    func control(_ control: NSControl, textView: NSTextView, doCommandBy commandSelector: Selector) -> Bool {
      switch commandSelector {
      case #selector(NSResponder.moveUp(_:)):
        return parent.onMoveUp()
      case #selector(NSResponder.moveDown(_:)):
        return parent.onMoveDown()
      case #selector(NSResponder.insertNewline(_:)):
        parent.onSubmit()
        return true
      case #selector(NSResponder.cancelOperation(_:)):
        parent.onCancel()
        return true
      case #selector(NSResponder.insertTab(_:)):
        return parent.onTabComplete()
      default:
        return false
      }
    }
  }
}
