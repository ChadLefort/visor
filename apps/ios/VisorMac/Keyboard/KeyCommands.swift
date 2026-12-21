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
  var pageHistory: PageHistory?

  func command(_ id: String) -> KeyCommand? {
    if let target = KeyMap.action(id)?.runs, target != id { return command(target) }

    if let motion = Self.motions[id] { return KeyCommand(doing: .press(motion)) }

    return PaneKeys.command(id) ?? appAction(id) ?? historyAction(id) ?? leaderAction(id) ?? goAction(id)
  }

  func labels(_ id: String) -> [String] { keyboard.preferences.keys.labels(id) }

  private static let motions: [String: KeyMotion] = [
    "nav.down": .down, "nav.up": .up, "nav.left": .left, "nav.right": .right, "nav.first": .first,
    "nav.last": .last, "nav.page-down": .pageDown, "nav.page-up": .pageUp, "scroll.line-down": .down,
    "scroll.line-up": .up, "scroll.top": .first, "scroll.bottom": .last, "scroll.page-down": .pageDown,
    "scroll.page-up": .pageUp,
  ]

  private var conversation: Ticket? {
    guard app.viewing == nil, case .conversation(let key)? = app.path.last else { return nil }

    return app.conversation(key)
  }

  private func appAction(_ id: String) -> KeyCommand? {
    switch id {
    case "app.palette": KeyCommand(doing: .run { app.paletteOpen.toggle() })
    case "app.sidebar": KeyCommand(doing: .run { keyboard.toggleSidebar() })
    case "app.filter": KeyCommand(doing: .run { keyboard.search() }, enabled: conversation == nil)
    case "app.focus": KeyCommand(doing: .run { keyboard.focusing.toggle() }, enabled: conversation != nil)
    case "mac.new-chat": KeyCommand(doing: .run { app.compose = NewChatRequest() })
    case "mac.settings": KeyCommand(doing: .run { app.showSettings() })
    case "app.details":
      KeyCommand(doing: .run { conversationKeys?.toggleDetails() }, enabled: conversationKeys != nil)
    case "leader.go-composer", "leader.composer":
      KeyCommand(doing: .run { conversationKeys?.focusComposer() }, enabled: conversationKeys != nil)
    default: nil
    }
  }

  private func historyAction(_ id: String) -> KeyCommand? {
    let history = keyboard.history

    return switch id {
    case "mac.back", "panes.back", "leader.back", "nav.previous-tab":
      if let page = pageHistory, page.canGoBack {
        KeyCommand(doing: .run(page.back))
      } else {
        KeyCommand(doing: .run { history.goBack(app) }, enabled: !history.back.isEmpty)
      }
    case "mac.forward", "panes.forward", "leader.forward", "nav.next-tab":
      if let page = pageHistory, page.canGoForward {
        KeyCommand(doing: .run(page.forward))
      } else {
        KeyCommand(doing: .run { history.goForward(app) }, enabled: !history.forward.isEmpty)
      }
    default: nil
    }
  }

  private func leaderAction(_ id: String) -> KeyCommand? {
    switch id {
    case "leader.keys": KeyCommand(doing: .run { keyboard.guideOpen = true })
    case "leader.archive":
      KeyCommand(
        doing: .run {
          if let item = conversation { app.perform(.archive(item.key, !item.isArchived)) }
        }, enabled: conversation != nil)
    case "leader.go-sidebar":
      KeyCommand(doing: .run { PaneFocus.focus(.sidebar) }, enabled: keyboard.columns != .detailOnly)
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
