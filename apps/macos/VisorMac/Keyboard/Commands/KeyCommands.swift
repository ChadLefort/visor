import AppKit
import SwiftUI
import VisorKit

enum KeyMotion {
  case down, up, left, right, first, last, pageDown, pageUp
}

struct KeyCommand {
  enum Doing {
    case run(() -> Void)
    case press(KeyMotion)
  }

  let doing: Doing
  var enabled = true

  func run() {
    if case .run(let action) = doing, enabled { action() }
  }
}

struct KeyCommands {
  let app: AppModel
  let keyboard: Keyboard
  var conversationKeys: ConversationKeys?
  var gitKeys: GitKeys?
  var pageHistory: PageHistory?
  var diffKeys: DiffKeys?

  func command(_ id: String) -> KeyCommand? {
    if let target = KeyMap.action(id)?.runs, target != id { return command(target) }

    if let motion = Self.motions[id] { return KeyCommand(doing: .press(motion)) }

    return conversationMove(id) ?? PaneKeys.command(id) ?? appAction(id) ?? conversationAction(id)
      ?? historyAction(id) ?? leaderAction(id) ?? goAction(id) ?? jumpAction(id) ?? placeAction(id)
  }

  private func jumpAction(_ id: String) -> KeyCommand? {
    guard ["scroll.next-item", "scroll.previous-item", "scroll.next-section", "scroll.previous-section"].contains(id)
    else { return nil }

    let forward = id.hasPrefix("scroll.next")
    let sections = id.hasSuffix("section")

    if let target = window?.firstResponder as? any VimJumpingTarget {
      return KeyCommand(doing: .run { target.jump(forward: forward, sections: sections) })
    }

    if let diffKeys {
      let step = forward ? 1 : -1

      if sections {
        return KeyCommand(
          doing: .run { diffKeys.stepChange?(step) },
          enabled: diffKeys.hasFiles && diffKeys.stepChange != nil)
      }

      return KeyCommand(doing: .run { diffKeys.stepFile(step) }, enabled: diffKeys.hasFiles)
    }

    return KeyCommand(doing: .run {}, enabled: false)
  }

  func labels(_ id: String) -> [String] { keyboard.preferences.keys.labels(id) }

  private static let motions: [String: KeyMotion] = [
    "nav.down": .down, "nav.up": .up, "nav.left": .left, "nav.right": .right, "nav.first": .first,
    "nav.last": .last, "nav.page-down": .pageDown, "nav.page-up": .pageUp, "scroll.line-down": .down,
    "scroll.line-up": .up, "scroll.top": .first, "scroll.bottom": .last, "scroll.page-down": .pageDown,
    "scroll.page-up": .pageUp,
  ]

  var conversation: Ticket? {
    guard app.viewing == nil, case .conversation(let key)? = app.path.last else { return nil }

    return app.conversation(key)
  }

  private func appAction(_ id: String) -> KeyCommand? {
    switch id {
    case "app.palette":
      KeyCommand(
        doing: .run {
          CodeFinderState.shared.close()
          app.paletteOpen.toggle()
        })
    case "app.sidebar": KeyCommand(doing: .run { keyboard.toggleSidebar() })
    case "app.filter": KeyCommand(doing: .run { keyboard.search() }, enabled: conversationKeys == nil)
    case "app.focus":
      KeyCommand(doing: .run { keyboard.focus(!keyboard.focusing) }, enabled: conversationKeys != nil)
    case "mac.new-chat": KeyCommand(doing: .run { app.compose = NewChatRequest() })
    case "mac.settings": KeyCommand(doing: .run { app.showSettings() })
    case "mac.restart-backend":
      KeyCommand(
        doing: .run { app.restartLocalBackend() },
        enabled: app.showsLocalBackendControls && !app.localBackend.busy && !app.localBackend.stopped
          && app.localBackend.failure == nil)
    case "mac.stop-backend":
      KeyCommand(
        doing: .run { app.requestStopLocalBackend() },
        enabled: app.showsLocalBackendControls && !app.localBackend.busy && !app.localBackend.stopped
          && app.localBackend.failure == nil)
    case "mac.start-backend":
      KeyCommand(
        doing: .run { app.launchLocalBackend() },
        enabled: app.showsLocalBackendControls && !app.localBackend.busy
          && (app.localBackend.stopped || app.localBackend.failure != nil))
    case "app.details":
      KeyCommand(doing: .run { conversationKeys?.toggleDetails() }, enabled: conversationKeys != nil)
    case "app.dictate":
      KeyCommand(doing: .run { conversationKeys?.dictate() }, enabled: conversationKeys?.focusComposer != nil)
    case "mac.checklist":
      KeyCommand(doing: .run { conversationKeys?.toggleChecklist() }, enabled: conversationKeys != nil)
    case "leader.composer":
      KeyCommand(
        doing: .run {
          conversationKeys?.focusComposer?()
          DispatchQueue.main.async { TextVim.shared.resetToInsert() }
        }, enabled: conversationKeys?.focusComposer != nil)
    case "leader.go-composer":
      KeyCommand(
        doing: .run {
          TextVim.shared.prepareLandingNormal()
          conversationKeys?.focusComposer?()
          let area: VimArea = PaneStore.shared.chrome ? .pane(PaneStore.shared.shown.focused) : .content
          VimFocus.shared.land(on: area)
        }, enabled: conversationKeys?.focusComposer != nil)
    default: nil
    }
  }

  private func conversationAction(_ id: String) -> KeyCommand? {
    let keys = conversationKeys

    return switch id {
    case "app.diff", "leader.diff":
      KeyCommand(doing: .run { gitKeys?.toggle() }, enabled: gitKeys != nil)
    case "leader.git-history": KeyCommand(doing: .run { gitKeys?.show(.history) }, enabled: gitKeys != nil)
    case "leader.go-git":
      KeyCommand(
        doing: .run {
          gitKeys?.show(.changes)
          DispatchQueue.main.async { PaneFocus.focus(.inspector) }
        }, enabled: gitKeys != nil)
    case "app.browser": KeyCommand(doing: .run { keys?.toggleBrowser?() }, enabled: keys?.toggleBrowser != nil)
    default: nil
    }
  }

  private func conversationMove(_ id: String) -> KeyCommand? {
    guard conversationKeys?.focusComposer != nil, id == "nav.pane-down" || id == "nav.pane-up", let window,
      !PaneFocus.inRail(in: window), !PaneFocus.inSidebar(in: window), !PaneFocus.inInspector(in: window)
    else { return nil }

    let typing = (window.firstResponder as? NSTextView)?.isEditable == true

    if id == "nav.pane-down", !typing { return command("leader.go-composer") }

    if id == "nav.pane-up", typing { return command("leader.go-conversation") }

    return nil
  }

  private func historyAction(_ id: String) -> KeyCommand? {
    switch id {
    case "mac.back", "panes.back", "leader.back": go(-1)
    case "mac.forward", "panes.forward", "leader.forward": go(1)
    case "nav.previous-tab", "nav.next-tab": tabStep(id == "nav.next-tab" ? 1 : -1)
    case "nav.previous-section": KeyCommand(doing: .run { VimRows.stepSection(-1, in: window) }, enabled: sections)
    case "nav.next-section": KeyCommand(doing: .run { VimRows.stepSection(1, in: window) }, enabled: sections)
    default: nil
    }
  }

  /// In Code, H and L step the editor's tabs as the page does, from the tree or the tab strip too; elsewhere they step
  /// the window's tabs, or go back and forward.
  private func tabStep(_ by: Int) -> KeyCommand {
    if onCode, CodeSession.focused.editor.tabs.count > 1 { return code(by > 0 ? .nextTab : .previousTab) }

    return KeyCommand(
      doing: .run {
        if !VimTabs.shared.step(by, in: window, area: { VimFocus.shared.area(of: $0, in: window) }) { go(by).run() }
      })
  }

  var window: NSWindow? { PaneStore.shared.canvas?.window ?? PaneWindows.main ?? NSApp.keyWindow }

  private var sections: Bool { VimRows.offersSections(in: window) }

  private func go(_ by: Int) -> KeyCommand {
    let direction: HistoryDirection = by < 0 ? .back : .forward
    let store = PaneStore.shared

    return KeyCommand(
      doing: .run { HistorySwipe.shared.navigate(direction) },
      enabled: store.step(direction, from: store.active) != nil)
  }

  private func leaderAction(_ id: String) -> KeyCommand? {
    switch id {
    case "leader.keys": KeyCommand(doing: .run { keyboard.guideOpen = true })
    case "leader.archive":
      KeyCommand(
        doing: .run {
          if let item = conversation { app.perform(.archive(item.key, !item.isArchived)) }
        }, enabled: conversation != nil)
    case "leader.go-rail":
      KeyCommand(doing: .run { PaneFocus.focus(.rail) }, enabled: keyboard.columns != .detailOnly)
    case "leader.go-sidebar":
      KeyCommand(
        doing: .run { PaneFocus.focus(keyboard.sidebarShown ? .sidebar : .rail) },
        enabled: keyboard.columns != .detailOnly)
    case "leader.go-conversation": KeyCommand(doing: .run { PaneFocus.focus(.content) })
    case "leader.go-details": KeyCommand(doing: .run { PaneFocus.focus(.inspector) }, enabled: conversation != nil)
    case "nav.pane-left": KeyCommand(doing: .run { PaneFocus.step(-1) })
    case "nav.pane-right": KeyCommand(doing: .run { PaneFocus.step(1) })
    default: nil
    }
  }

  private func goAction(_ id: String) -> KeyCommand? {
    guard let view = KeyMap.action(id)?.view, let place = Place(view: view) else { return nil }

    return KeyCommand(doing: .run { app.show(place.path) }, enabled: app.reachable(place))
  }
}
