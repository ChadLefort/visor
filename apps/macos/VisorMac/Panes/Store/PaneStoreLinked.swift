import AppKit
import SwiftUI
import VisorKit

enum LinkedPaneKind {
  case browser
  case device
}

enum LinkedConversationState: Equatable {
  case open
  case closed
  case archived
  case deleted

  var notice: String? {
    switch self {
    case .open: nil
    case .closed: "Conversation closed"
    case .archived: "Conversation archived"
    case .deleted: "Conversation deleted"
    }
  }
}

extension PaneStore {
  func linkedPane(for conversation: String, kind: LinkedPaneKind) -> PaneID? {
    let docked = workspaces.flatMap(\.panes)
    let all = docked + floating.map(\.pane)

    return all.first { id in
      guard let model = models[id] else { return false }

      return switch kind {
      case .browser: model.browserPane?.conversation == conversation
      case .device: model.devicePane?.conversation == conversation
      }
    }
  }

  func conversationPane(for conversation: String) -> (workspace: String, pane: PaneID)? {
    let ordered = [shown] + workspaces.filter { $0.id != shownID }

    for workspace in ordered {
      for pane in workspace.panes {
        if showsConversation(pane, key: conversation) { return (workspace.id, pane) }
      }
    }

    return nil
  }

  func floatingConversationPane(for conversation: String) -> PaneID? {
    floating.first { showsConversation($0.pane, key: conversation) }?.pane
  }

  func isConversationOpen(_ conversation: String) -> Bool {
    conversationPane(for: conversation) != nil || floatingConversationPane(for: conversation) != nil
  }

  func conversationState(for conversation: String) -> LinkedConversationState {
    if let ticket = app.conversation(conversation) {
      if ticket.isArchived { return .archived }

      return isConversationOpen(conversation) ? .open : .closed
    }

    if app.dashboard != nil { return .deleted }

    return isConversationOpen(conversation) ? .open : .closed
  }

  func isLinkedPaneFocused(_ pane: PaneID) -> Bool {
    if floats(pane) { return keyed == pane }

    return keyed == nil && shown.panes.contains(pane) && shown.focused == pane
  }

  func focusPane(_ pane: PaneID, keys: Bool = true) {
    if floats(pane) {
      PaneWindows.shared.raise(pane)
      follow(pane)

      return
    }

    if let workspace = workspaces.first(where: { $0.panes.contains(pane) }) {
      if workspace.id != shownID { show(workspace.id) }

      focus(pane, keys: keys)
    }
  }

  func toggleLinkedPane(for conversation: String, kind: LinkedPaneKind, from source: PaneID? = nil) {
    if let existing = linkedPane(for: conversation, kind: kind) {
      if isLinkedPaneFocused(existing) {
        close(existing)
      } else {
        focusPane(existing)
      }

      return
    }

    _ = openLinkedPane(for: conversation, kind: kind, from: source, focusing: true)
  }

  @discardableResult
  func openLinkedPane(
    for conversation: String, kind: LinkedPaneKind, from source: PaneID? = nil, focusing: Bool = false
  ) -> PaneID? {
    if let existing = linkedPane(for: conversation, kind: kind) {
      if focusing { focusPane(existing) }

      return existing
    }

    let anchor =
      source.flatMap { id in workspaces.contains { $0.panes.contains(id) } ? id : nil }
      ?? conversationPane(for: conversation)?.pane ?? shown.focused

    guard
      let created = open(.right, beside: anchor, focusing: focusing)
        ?? open(.down, beside: anchor, focusing: focusing)
        ?? (focusing ? open(along: .right) : nil)
    else { return nil }

    switch kind {
    case .browser:
      let isGeneral = app.conversation(conversation)?.isChat ?? false
      models[created]?.show(BrowserPaneModel(conversation: conversation, isGeneral: isGeneral))
    case .device: models[created]?.show(DevicePaneModel(conversation: conversation))
    }

    models[created]?.companion = anchor

    return created
  }

  func step(_ direction: HistoryDirection, from model: PaneModel) -> (pane: PaneModel, move: History.Move)? {
    if let move = model.move(direction, among: app.tabs) { return (model, move) }

    guard let pane = companion(of: model), let move = pane.move(direction, among: app.tabs) else { return nil }

    let taking = History.Move(pictures: move.pictures) {
      model.companion = pane.id
      move.take()
    }

    return (pane, taking)
  }

  func companion(of model: PaneModel) -> PaneModel? {
    guard let conversation = model.linkedConversation,
      let beside = model.companion ?? conversationPane(for: conversation)?.pane, shown.panes.contains(beside)
    else { return nil }

    return models[beside]
  }

  func focusConversation(_ conversation: String, from source: PaneID? = nil) {
    if let found = conversationPane(for: conversation) {
      if found.workspace != shownID { show(found.workspace) }

      focus(found.pane)

      return
    }

    if let floated = floatingConversationPane(for: conversation) {
      PaneWindows.shared.raise(floated)
      follow(floated)

      return
    }

    guard app.conversation(conversation) != nil else { return }

    let routes = app.routes(toConversation: conversation)

    if let source,
      let created = open(.left, beside: source, focusing: true) ?? open(.up, beside: source, focusing: true)
    {
      fill(created, with: routes)

      return
    }

    app.showConversation(conversation)
  }

  func detachLinkedConversation(in pane: PaneID) {
    guard let model = models[pane] else { return }

    model.browserPane?.detachConversation()
    model.devicePane?.detachConversation()
  }

  private func showsConversation(_ pane: PaneID, key: String) -> Bool {
    guard let model = models[pane], model.isPage else { return false }

    let place = model.navigation.shown(among: app.tabs)
    let pages = model.navigation.paths[place] ?? []

    if case .conversation(let shownKey) = pages.last { return shownKey == key }

    return false
  }
}

extension View {
  func opensLinkedPanesForTools(model: ConversationModel, pane: PaneID?) -> some View {
    modifier(AgentToolPaneOpener(model: model, pane: pane))
  }
}

private struct AgentToolPaneOpener: ViewModifier {
  @Environment(AppModel.self) private var app
  @Environment(PaneStore.self) private var store
  let model: ConversationModel
  let pane: PaneID?
  @State private var seenTools: Set<String> = []

  func body(content: Content) -> some View {
    content
      .onChange(of: readable) { _, tools in
        guard model.instance == nil else { return }

        for tool in tools where seenTools.insert(tool.id).inserted {
          handle(tool)
        }
      }
  }

  private var readable: [LiveTool] {
    model.tools.filter { $0.name != "screen" || !arguments(of: $0).isEmpty }
  }

  private func arguments(of tool: LiveTool) -> String {
    guard tool.arguments.isEmpty else { return tool.arguments }

    return model.messages.last { $0.toolCallId == tool.id }?.toolArguments ?? ""
  }

  private func handle(_ tool: LiveTool) {
    if tool.name == "connected_tab" {
      _ = store.openLinkedPane(for: model.key, kind: .browser, from: pane, focusing: false)

      return
    }

    guard tool.name == "screen", let fields = JSONValue.parse(arguments(of: tool)) else { return }

    let action = fields["action"]?.string
    let screen = fields["screen"]?.string

    if screen?.hasPrefix("device:") == true || action == "boot" || action == "swipe" || action == "press" {
      if let id = store.openLinkedPane(for: model.key, kind: .device, from: pane, focusing: false),
        let screen, screen.hasPrefix("device:")
      {
        store.models[id]?.devicePane?.deviceId = String(screen.dropFirst("device:".count))
      }

      return
    }

    guard action != nil, action != "list" else { return }

    if let id = store.openLinkedPane(for: model.key, kind: .browser, from: pane, focusing: false),
      let address = fields["url"]?.string.flatMap(URL.init(string:)),
      let client = app.client,
      let browser = store.models[id]?.browserPane
    {
      browser.session.open(address, BrowserReach(client: client, linkedHosts: app.group.hosts)) { _ in false }
    }
  }
}
