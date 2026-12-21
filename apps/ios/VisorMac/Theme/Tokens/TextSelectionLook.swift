import AppKit
import SwiftUI
import VisorKit

enum TextSelectionLook {
  static func apply(to textView: NSTextView) {
    guard !(textView.delegate is NSSecureTextField) else { return }

    let background = NSColor(Palette.accent.opacity(DesktopLayout.shared.selectionShare))
    let foreground = NSColor(Palette.text)

    if textView.selectedTextAttributes.count == 2,
      textView.selectedTextAttributes[.backgroundColor] as? NSColor == background,
      textView.selectedTextAttributes[.foregroundColor] as? NSColor == foreground
    {
      return
    }

    textView.selectedTextAttributes = [
      .backgroundColor: background,
      .foregroundColor: foreground,
    ]
  }
}
