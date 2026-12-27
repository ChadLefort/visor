import AppKit
import TerminalCore
import VisorKit

extension TerminalCanvas: NSMenuItemValidation {
  override func menu(for event: NSEvent) -> NSMenu? {
    let menu = NSMenu()

    if let link = link(at: gridPoint(event)) {
      let (open, copy) = link.url.isFileURL ? ("Open file", "Copy path") : ("Open link", "Copy link")

      menu.addItem(withTitle: open, action: #selector(openLink(_:)), keyEquivalent: "").representedObject = link.url
      menu.addItem(withTitle: copy, action: #selector(copyLink(_:)), keyEquivalent: "").representedObject = link.text

      menu.addItem(.separator())
    }

    menu.addItem(withTitle: "Copy", action: #selector(copy(_:)), keyEquivalent: "")
    menu.addItem(withTitle: "Paste", action: #selector(paste(_:)), keyEquivalent: "")
    menu.addItem(withTitle: "Select all", action: #selector(selectAll(_:)), keyEquivalent: "")
    menu.addItem(.separator())
    menu.addItem(withTitle: "Bigger text", action: #selector(biggerText(_:)), keyEquivalent: "")
    menu.addItem(withTitle: "Smaller text", action: #selector(smallerText(_:)), keyEquivalent: "")
    menu.addItem(withTitle: "Usual text size", action: #selector(usualText(_:)), keyEquivalent: "")

    for item in menu.items { item.target = self }

    return menu
  }

  func validateMenuItem(_ item: NSMenuItem) -> Bool {
    let sizes = TerminalSettings.fontSizes

    switch item.action {
    case #selector(copy(_:)): return selection != nil
    case #selector(paste(_:)): return acceptsInput && NSPasteboard.general.string(forType: .string) != nil
    case #selector(selectAll(_:)): return terminal != nil
    case #selector(biggerText(_:)): return fontSize < sizes.upperBound
    case #selector(smallerText(_:)): return fontSize > sizes.lowerBound
    case #selector(usualText(_:)): return fontSize != CGFloat(TerminalSettings.defaultFontSize)
    default: return true
    }
  }

  @objc private func openLink(_ item: NSMenuItem) {
    if let url = item.representedObject as? URL { openLink(url) }
  }

  @objc private func copyLink(_ item: NSMenuItem) {
    guard let text = item.representedObject as? String else { return }

    NSPasteboard.general.clearContents()
    NSPasteboard.general.setString(text, forType: .string)
  }
}
