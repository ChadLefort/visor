#if os(macOS)
  import AppKit

  struct SavedFocus {
    private weak var owner: NSResponder?
    private let selection: NSRange?

    init(in window: NSWindow) {
      owner = Self.owner(of: window.firstResponder)
      selection = (window.firstResponder as? NSTextView)?.selectedRange()
    }

    func restore(in window: NSWindow) -> Bool {
      guard let view = owner as? NSView, view.window === window, window.makeFirstResponder(view) else { return false }

      // oxlint-disable-next-line visor/comments -- AppKit selects a text field's whole text when it takes focus
      // AppKit selects all of a text field's text when it becomes first responder, which the next key would replace.
      if let selection, let editor = window.firstResponder as? NSTextView { editor.setSelectedRange(selection) }

      return true
    }

    // oxlint-disable-next-line visor/comments -- AppKit's shared field editor
    /// A text field edits through the window's shared field editor, which leaves the window once focus moves on, so the
    /// field itself is what gets focus back.
    static func owner(of responder: NSResponder?) -> NSResponder? {
      guard let editor = responder as? NSTextView, editor.isFieldEditor else { return responder }

      return editor.delegate as? NSResponder ?? responder
    }
  }

  extension NSView {
    var takesClicks: Bool {
      let seen = visibleRect

      guard !seen.isEmpty, let frame = window?.contentView?.superview else { return false }

      return frame.hitTest(convert(CGPoint(x: seen.midX, y: seen.midY), to: nil))?.isDescendant(of: self) == true
    }
  }
#endif
