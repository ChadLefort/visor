import AppKit
import VisorKit

struct PaneRefusal: Error {
  let message: String

  init(_ message: String) { self.message = message }
}

struct PaneCommandRunner {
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
      return try await split(command)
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
    let floats = store.floats(pane)

    windows.focus(floats ? pane : nil)

    if floats {
      store.follow(pane)
    } else if let workspace = store.workspaces.first(where: { $0.panes.contains(pane) }) {
      store.follow(nil)

      if workspace.id != store.shownID { store.show(workspace.id) }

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
    guard store.floats(pane) else { throw PaneRefusal("Pane \(pane.raw) is not in a window of its own.") }

    let target: PaneDropTarget? = command.direction == .down ? .beside(store.shown.focused, .down) : nil

    guard await windows.dock(pane, to: target, keys: command.focus == true) else {
      throw PaneRefusal(PaneLimits.shared.refusal(to: "dock", beside: store.shown.panes.count))
    }

    return answer(changed: pane)
  }

  // MARK: Panes

  private func known(_ pane: PaneID?) throws -> PaneID {
    guard let pane else { return store.keyed ?? store.shown.focused }

    guard store.models[pane] != nil else { throw PaneRefusal("There is no pane \(pane.raw).") }

    return pane
  }

  private func docked(_ pane: PaneID?) throws -> PaneID {
    let pane = try known(pane ?? store.shown.focused)

    guard !store.floats(pane) else { throw PaneRefusal("Pane \(pane.raw) is in a window of its own. Dock it first.") }

    return pane
  }

  private func shown(_ pane: PaneID?) throws -> PaneID {
    let pane = try docked(pane)

    guard store.shown.panes.contains(pane) else {
      let name = store.workspaces.first { $0.panes.contains(pane) }.map(store.tabLabel) ?? ""

      throw PaneRefusal("Pane \(pane.raw) is in the tab \(name), which is not showing. Focus it first.")
    }

    return pane
  }

  private func workspace(named asked: String?) throws -> PaneWorkspace {
    guard let asked else { return store.shown }

    let named = { (tab: PaneWorkspace) in
      [tab.id, store.tabLabel(tab), store.tabName(tab), store.tabNumber(tab.id).map(String.init)].contains(asked)
    }

    guard let workspace = store.workspaces.first(where: named) else { throw PaneRefusal("There is no tab \(asked).") }

    return workspace
  }

  private func split(_ command: PaneCommand) async throws -> PanesAnswer {
    let target = try docked(command.pane)
    let home = store.workspaces.first { $0.panes.contains(target) } ?? store.shown

    if let code = existingCode(for: command, in: home) {
      let filling = try await filling(command, beside: code)

      return try replace(code, with: filling, focus: command.focus == true)
    }

    try requireSplitRoom(command.direction, beside: target, in: home)

    let filling = try await filling(command, beside: target)

    return answer(changed: try make(command.direction, beside: target, for: command, filling))
  }

  private func open(_ command: PaneCommand) async throws -> PanesAnswer {
    if command.workspace == "new" {
      let limit = PaneLimits.shared.workspaces

      guard store.workspaces.count < limit else { throw PaneRefusal("\(limit) tabs is the most.") }

      let filling = try await filling(command, beside: nil)

      guard let pane = store.newTab(showing: command.focus == true) else {
        discard(filling)
        throw PaneRefusal("\(limit) tabs is the most.")
      }

      fill(pane, with: filling)

      if command.focus == true { give(pane) }

      return answer(changed: pane)
    }

    let asked = try workspace(named: command.workspace)
    var target = try docked(command.pane ?? (command.workspace == nil ? nil : asked.focused))
    let home = store.workspaces.first { $0.panes.contains(target) } ?? store.shown

    guard command.workspace == nil || home.id == asked.id else {
      throw PaneRefusal("Pane \(target.raw) is not in the tab \(store.tabLabel(asked)).")
    }

    var direction = command.direction ?? (replaces(target, in: home) ? .replace : .right)

    if let code = existingCode(for: command, in: home) {
      target = code
      direction = .replace
    }

    if direction == .replace {
      try requireReplaceable(target)

      let filling = try await filling(command, beside: target)

      return try replace(target, with: filling, focus: command.focus == true)
    }

    try requireSplitRoom(direction, beside: target, in: home)

    let filling = try await filling(command, beside: target)

    return answer(changed: try make(direction, beside: target, for: command, filling))
  }

  private func requireReplaceable(_ target: PaneID) throws {
    guard let model = store.models[target] else { throw PaneRefusal("There is no pane \(target.raw).") }

    guard !model.choosing else { throw PaneRefusal("The owner is choosing in that pane.") }

    guard !model.hasUnopenedShell else {
      throw PaneRefusal(
        "The Mac has not opened that terminal yet, so it cannot tell what runs in it. Focus it first, or open this beside it."
      )
    }

    if let program = model.runningProgram {
      throw PaneRefusal("That terminal is running \(program). Open this beside it, or ask the owner to close it.")
    }
  }

  private func replace(_ target: PaneID, with filling: Filling, focus: Bool) throws -> PanesAnswer {
    do {
      try requireReplaceable(target)
    } catch {
      discard(filling)
      throw error
    }

    fill(target, with: filling)

    if focus { give(target) }

    return answer(changed: target)
  }

  private func replaces(_ pane: PaneID, in home: PaneWorkspace) -> Bool {
    guard let model = store.models[pane] else { return false }

    if case .empty = model.showing { return true }

    return home.panes.count == 1 && model.isPage && app.place(in: model) == .home && app.pages(in: model).isEmpty
  }

  private func showsCode(_ pane: PaneID) -> Bool {
    store.models[pane].map { $0.isPage && app.place(in: $0) == .code } ?? false
  }

  private func existingCode(for command: PaneCommand, in home: PaneWorkspace) -> PaneID? {
    guard command.content == .file || (command.content == .place && command.place == "code") else { return nil }

    return home.panes.first(where: showsCode)
  }

  private func requireSplitRoom(
    _ direction: PaneCommand.Direction?, beside target: PaneID, in home: PaneWorkspace
  ) throws {
    let side: PaneSide = direction == .down ? .down : .right

    guard home.splitting(target, side, new: PaneID(), in: store.bounds) != nil else {
      throw PaneRefusal(PaneLimits.shared.refusal(to: "split", beside: home.panes.count))
    }
  }

  private func make(
    _ direction: PaneCommand.Direction?, beside target: PaneID, for command: PaneCommand, _ filling: Filling
  ) throws -> PaneID {
    let home = store.workspaces.first { $0.panes.contains(target) } ?? store.shown

    guard let pane = store.open(direction == .down ? .down : .right, beside: target, focusing: command.focus == true)
    else {
      discard(filling)
      throw PaneRefusal(PaneLimits.shared.refusal(to: "split", beside: home.panes.count))
    }

    fill(pane, with: filling)

    if command.focus == true { give(pane) }

    return pane
  }

  private func close(_ pane: PaneID) throws -> PanesAnswer {
    guard store.floats(pane) || store.shown.panes.count > 1 || store.workspaces.count > 1 else {
      throw PaneRefusal("The window's last pane stays.")
    }

    if let program = store.models[pane]?.runningProgram {
      throw PaneRefusal("That terminal is running \(program). The owner closes those.")
    }

    store.close(pane)

    return answer()
  }
}
