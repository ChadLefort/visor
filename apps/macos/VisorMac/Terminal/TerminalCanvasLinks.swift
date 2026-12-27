import AppKit
import TerminalCore

extension TerminalCanvas {
  override func mouseMoved(with event: NSEvent) { findLink(event.modifierFlags) }

  override func mouseExited(with event: NSEvent) { link = nil }

  override func flagsChanged(with event: NSEvent) {
    findLink(event.modifierFlags)
    super.flagsChanged(with: event)
  }

  func findLink(_ flags: NSEvent.ModifierFlags = NSEvent.modifierFlags) {
    guard flags.contains(.command), !covered, let window else {
      link = nil
      return
    }

    let mouse = convert(window.mouseLocationOutsideOfEventStream, from: nil)

    link = bounds.contains(mouse) ? link(at: gridPoint(mouse)) : nil
  }

  func link(at point: GridPoint) -> TerminalTextLink? {
    terminal?.link(column: point.column, row: point.row, file: findFile)
  }
}
