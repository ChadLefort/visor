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
    let limits = PaneLimits.shared

    guard store.floats(pane) else { throw PaneRefusal("Pane \(pane.raw) is not in a window of its own.") }

    let target = dockTarget(for: pane, direction: command.direction)

    guard await windows.dock(pane, to: target, keys: command.focus == true) else {
      throw PaneRefusal(
        store.shown.panes.count < limits.panes
          ? "No room to dock: a pane would be under \(Int(limits.minWidth)) by \(Int(limits.minHeight))."
          : "\(limits.panes) panes is the most.")
    }

    return answer(changed: pane)
  }

  private func dockTarget(for pane: PaneID, direction: PaneCommand.Direction?) -> PaneDropTarget? {
    if direction == .down { return .beside(store.shown.focused, .down) }

    if direction == .right { return nil }

    let focused = store.shown.focused

    if case .empty? = store.models[focused]?.showing { return nil }

    let frames = store.shown.frames(in: store.bounds).panes
    let area = { (id: PaneID) in (frames[id]?.width ?? 0) * (frames[id]?.height ?? 0) }
    let others = store.shown.panes.filter { $0 != focused }.sorted { area($0) > area($1) }
    let beside = ([focused] + others).flatMap { [PaneDropTarget.beside($0, .right), .beside($0, .down)] }
    let places = beside + [.along(.right), .along(.down)]

    return places.first { fits($0, pane: pane) }
  }

  private func fits(_ target: PaneDropTarget, pane: PaneID) -> Bool {
    switch target {
    case .beside(let beside, let side): store.shown.splitting(beside, side, new: pane, in: store.bounds) != nil
    case .along(let side): store.shown.splittingRoot(side, new: pane, in: store.bounds) != nil
    case .onto: true
    }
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
      guard store.models[target]?.choosing != true else { throw PaneRefusal("The owner is choosing in that pane.") }

      let filling = try await filling(command, beside: target)

      return try replace(target, with: filling, focus: command.focus == true)
    }

    try requireSplitRoom(direction, beside: target, in: home)

    let filling = try await filling(command, beside: target)

    return answer(changed: try make(direction, beside: target, for: command, filling))
  }

  private func replace(_ target: PaneID, with filling: Filling, focus: Bool) throws -> PanesAnswer {
    guard store.models[target]?.choosing != true else {
      discard(filling)
      throw PaneRefusal("The owner is choosing in that pane.")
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
    let limits = PaneLimits.shared

    guard home.panes.count < limits.panes else { throw PaneRefusal("\(limits.panes) panes is the most.") }

    let side: PaneSide = direction == .down ? .down : .right

    guard home.splitting(target, side, new: PaneID(), in: store.bounds) != nil else {
      throw PaneRefusal("No room to split: a pane would be under \(Int(limits.minWidth)) by \(Int(limits.minHeight)).")
    }
  }

  private func make(
    _ direction: PaneCommand.Direction?, beside target: PaneID, for command: PaneCommand, _ filling: Filling
  ) throws -> PaneID {
    let limits = PaneLimits.shared
    let home = store.workspaces.first { $0.panes.contains(target) } ?? store.shown

    guard home.panes.count < limits.panes else {
      discard(filling)
      throw PaneRefusal("\(limits.panes) panes is the most.")
    }

    guard let pane = store.open(direction == .down ? .down : .right, beside: target, focusing: command.focus == true)
    else {
      discard(filling)
      throw PaneRefusal("No room to split: a pane would be under \(Int(limits.minWidth)) by \(Int(limits.minHeight)).")
    }

    fill(pane, with: filling)

    if command.focus == true { give(pane) }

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
}
