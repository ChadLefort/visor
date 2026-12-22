#if os(macOS)
  import AppKit
  import SwiftUI
  import VisorKit

  /// What the Mac app's Vim keys tell the shared controls, and what the controls tell them.
  protocol VimKeys: AnyObject {
    var on: Bool { get }
    var map: KeyMap { get }
    var showsRing: Bool { get }
    var mode: PromptMode { get }
    var pending: String { get }

    func showsRing(in area: VimArea) -> Bool
    func isDimmed(_ area: VimArea) -> Bool
    func moved()
    func focusChanged()
    func register(_ view: NSView, for area: VimArea)
    func unregister(_ view: NSView)
    func register(_ field: TextVimAnchorView)
    func unregister(_ field: TextVimAnchorView)
  }

  extension VimKeys {
    func mode(typing: Bool) -> PromptMode? { typing && on ? mode : nil }
  }

  extension EnvironmentValues {
    @Entry var vimKeys: (any VimKeys)?
    @Entry var vimArea: VimArea?
    @Entry var vimCovered = false
  }
#endif
