import AppKit
import VisorKit

private struct PaneRefusal: Error {
  let message: String

  init(_ message: String) { self.message = message }
}

struct PaneCommandRunner {
  private enum Filling {
    case picker, chat
    case pages([Route])
    case terminal(folder: String?)
  }

  let app: AppModel
  let store: PaneStore
  private let windows = PaneWindows.shared

  func run(_ command: PaneCommand) async -> PaneOutcome {
    do {
      return .layout(try await perform(command))
    } catch let refusal as PaneRefusal {
      return .refused(refusal.message)
    } catch {
      return .refused("The Mac could not do that.")
    }
  }

  private func perform(_ command: PaneCommand) async throws -> PanesAnswer {
    switch command.action {
    case .list:
      return answer(for: try workspace(named: command.workspace))
    case .open:
      return try await open(command)
    case .split:
      let filling = try await filling(command)
      let pane = try make(command.direction, beside: try docked(command.pane), for: command, filling)

      return answer(changed: pane)
    case .focus:
      let pane = try known(command.pane)

      give(pane)

      return answer(changed: pane)
    case .close:
      let pane = try known(command.pane)

      return try close(store.floats(pane) ? pane : try shown(pane))
    case .maximize:
      let pane = try shown(command.pane)

      guard store.shown.panes.count > 1 else {
        throw PaneRefusal("There is only one pane, so it already fills the window.")
      }

      store.toggleMaximized(pane, keys: false)

      return answer(changed: pane)
    case .float:
      return try float(try shown(command.pane))
    case .dock:
      return try await dock(try known(command.pane), command)
    }
  }

  private func give(_ pane: PaneID) {
    windows.focus(store.floats(pane) ? pane : nil)

    if let workspace = store.workspaces.first(where: { $0.panes.contains(pane) }) {
      store.show(workspace.id)
      store.focus(pane)
    }
  }

  private func float(_ pane: PaneID) throws -> PanesAnswer {
    guard windows.room else {
      throw PaneRefusal("\(PaneLimits.shared.floating) panes in windows of their own is the most.")
    }

    windows.float(pane, keys: false)

    guard store.floats(pane) else { throw PaneRefusal("The Mac could not move that pane to a window of its own.") }

    return answer(changed: pane)
  }

  private func dock(_ pane: PaneID, _ command: PaneCommand) async throws -> PanesAnswer {
    let limits = PaneLimits.shared
    let target = command.direction == .down ? PaneDropTarget.beside(store.shown.focused, .down) : nil

    guard store.floats(pane) else { throw PaneRefusal("Pane \(pane.raw) is not in a window of its own.") }

    guard await windows.dock(pane, to: target, keys: command.focus == true) else {
      throw PaneRefusal(
        store.shown.panes.count < limits.panes
          ? "No room to dock: a pane would be under \(Int(limits.minWidth)) by \(Int(limits.minHeight))."
          : "\(limits.panes) panes is the most.")
    }

    return answer(changed: pane)
  }

  // MARK: Panes

  private func known(_ pane: PaneID?) throws -> PaneID {
    guard let pane else { return store.shown.focused }

    guard store.models[pane] != nil else { throw PaneRefusal("There is no pane \(pane.raw).") }

    return pane
  }

  private func docked(_ pane: PaneID?) throws -> PaneID {
    let pane = try known(pane)

    guard !store.floats(pane) else { throw PaneRefusal("Pane \(pane.raw) is in a window of its own. Dock it first.") }

    return pane
  }

  private func shown(_ pane: PaneID?) throws -> PaneID {
    let pane = try docked(pane)

    guard store.shown.panes.contains(pane) else {
      let name = store.workspaces.first { $0.panes.contains(pane) }?.name ?? ""

      throw PaneRefusal("Pane \(pane.raw) is in the workspace \(name), which is not showing. Focus it first.")
    }

    return pane
  }

  private func workspace(named asked: String?) throws -> PaneWorkspace {
    guard let asked else { return store.shown }

    guard let workspace = store.workspaces.first(where: { $0.id == asked || $0.name == asked }) else {
      throw PaneRefusal("There is no workspace \(asked).")
    }

    return workspace
  }

  private func open(_ command: PaneCommand) async throws -> PanesAnswer {
    let filling = try await filling(command)

    if command.workspace == "new" {
      let limit = PaneLimits.shared.workspaces

      guard store.workspaces.count < limit else { throw PaneRefusal("\(limit) workspaces is the most.") }

      guard let pane = store.newWorkspace(showing: command.focus == true) else {
        throw PaneRefusal("\(limit) workspaces is the most.")
      }

      fill(pane, with: filling)

      return answer(changed: pane)
    }

    let asked = try workspace(named: command.workspace)
    var target = try docked(command.pane ?? (command.workspace == nil ? nil : asked.focused))
    let home = store.workspaces.first { $0.panes.contains(target) } ?? store.shown

    guard command.workspace == nil || home.id == asked.id else {
      throw PaneRefusal("Pane \(target.raw) is not in the workspace \(asked.name).")
    }

    var direction = command.direction ?? (replaces(target, in: home) ? .replace : .right)

    // oxlint-disable-next-line visor/comments -- CodeSession.shared is one editor session for the whole app
    // Code keeps one editor session for the app, so a file goes to the pane that already shows Code.
    if command.content == .file, let code = home.panes.first(where: showsCode) {
      target = code
      direction = .replace
    }

    guard direction != .replace else {
      guard store.models[target]?.choosing != true else { throw PaneRefusal("The owner is choosing in that pane.") }

      fill(target, with: filling)

      if command.focus == true { give(target) }

      return answer(changed: target)
    }

    return answer(changed: try make(direction, beside: target, for: command, filling))
  }

  private func replaces(_ pane: PaneID, in home: PaneWorkspace) -> Bool {
    guard let model = store.models[pane] else { return false }

    if case .empty = model.showing { return true }

    return home.panes.count == 1 && model.isPage && app.place(in: model) == .home && app.pages(in: model).isEmpty
  }

  private func showsCode(_ pane: PaneID) -> Bool {
    store.models[pane].map { $0.isPage && app.place(in: $0) == .code } ?? false
  }

  private func make(
    _ direction: PaneCommand.Direction?, beside target: PaneID, for command: PaneCommand, _ filling: Filling
  ) throws -> PaneID {
    let limits = PaneLimits.shared
    let home = store.workspaces.first { $0.panes.contains(target) } ?? store.shown

    guard home.panes.count < limits.panes else { throw PaneRefusal("\(limits.panes) panes is the most.") }

    if command.focus == true { give(target) }

    guard let pane = store.open(direction == .down ? .down : .right, beside: target, focusing: command.focus == true)
    else {
      throw PaneRefusal("No room to split: a pane would be under \(Int(limits.minWidth)) by \(Int(limits.minHeight)).")
    }

    fill(pane, with: filling)

    return pane
  }

  private func close(_ pane: PaneID) throws -> PanesAnswer {
    guard store.floats(pane) || store.shown.panes.count > 1 else { throw PaneRefusal("The window's last pane stays.") }

    if let program = store.models[pane]?.runningProgram {
      throw PaneRefusal("That terminal is running \(program). The owner closes those.")
    }

    store.close(pane)

    return answer()
  }

  // MARK: Content

  private func filling(_ command: PaneCommand) async throws -> Filling {
    switch command.content {
    case nil: return .picker
    case .chat: return .chat
    case .terminal:
      guard app.client != nil else { throw PaneRefusal("Visor is not reachable.") }

      return .terminal(folder: command.directory)
    case .place:
      guard let place = command.place.flatMap(Place.init(view:)) else {
        throw PaneRefusal("The Mac app has no such place.")
      }

      return .pages(try reachable(place.path))
    case .conversation:
      let key = command.conversation ?? ""

      guard app.conversation(key) != nil else { throw PaneRefusal("There is no conversation \(key).") }

      return .pages(app.routes(toConversation: key))
    case .link:
      let pages = PaneRoutes.pages(command.path ?? "", app: app)

      guard pages.count > 1 else { throw PaneRefusal("That link opens nothing in the Mac app.") }

      return .pages(try reachable(pages))
    case .page:
      return .pages(try reachable([.sites, .site(try await site(command.url ?? ""))]))
    case .file:
      let directory = command.directory ?? ""
      let folder = CodeDirectory(path: directory, name: (directory as NSString).lastPathComponent)

      return .pages(try reachable([.code, .editor(folder, command.file ?? "")]))
    }
  }

  private func reachable(_ pages: [Route]) throws -> [Route] {
    if let place = pages.first.flatMap(Place.init(root:)), !app.tabs.contains(place) {
      throw PaneRefusal("\(place.title) is turned off in this Visor.")
    }

    return pages
  }

  private func site(_ address: String) async throws -> Site {
    guard let url = URL(string: address), let typed = Site.typed(address) else {
      throw PaneRefusal("That address is not a web page.")
    }

    await app.sites.load(app.client)

    return Site.listed(url, in: app.sites.listed).map { $0.site.at($0.address) } ?? typed
  }

  private func fill(_ pane: PaneID, with filling: Filling) {
    switch filling {
    case .picker: break
    case .pages(let pages): store.fill(pane, with: pages)
    case .terminal(let folder?): store.models[pane]?.show(TerminalPaneModel(in: .folder(folder), agent: true))
    case .terminal(nil): store.openTerminal(in: pane, agent: true)
    case .chat: store.models[pane]?.showNewChat()
    }
  }
}
