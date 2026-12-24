import VisorKit

extension AppModel {
  func shellPlace(of key: String) -> PaneShellPlace { conversation(key)?.shellInVm ?? .conversation(key) }
}

extension PaneStore {
  func openVmTerminal(folder: String, name: String, from source: PaneID? = nil) {
    let all = workspaces.flatMap(\.panes) + floating.map(\.pane)

    if let existing = all.first(where: { id in
      if case .terminal(let terminal) = models[id]?.showing { terminal.vmFolder == folder } else { false }
    }) {
      focusPane(existing)

      return
    }

    let anchor =
      source.flatMap { id in workspaces.contains { $0.panes.contains(id) } ? id : nil } ?? shown.focused

    guard
      let created = open(.right, beside: anchor, focusing: true)
        ?? open(.down, beside: anchor, focusing: true)
        ?? open(along: .right)
    else { return }

    models[created]?.show(TerminalPaneModel(in: .vm(folder), vmName: name))
  }

  func openTerminal(in pane: PaneID, agent: Bool = false) {
    guard let model = models[pane] else { return }

    let beside = model.origin.flatMap { models[$0.pane] }

    if case .terminal(let terminal) = beside?.showing, let shell = terminal.shellID {
      model.show(TerminalPaneModel(in: .here(from: shell), fontSize: terminal.fontSize, agent: agent))
    } else if let beside, beside.isPage, case .conversation(let key) = AppModel.shared.pages(in: beside).last {
      model.show(TerminalPaneModel(in: AppModel.shared.shellPlace(of: key), agent: agent))
    } else {
      model.show(TerminalPaneModel(agent: agent))
    }
  }

  func detachedShells() async -> [PaneShell] {
    guard let client = try? await AppModel.shared.paneClient(nil),
      let shells = try? await ShellConnection.paneShells(client, host: PaneInstall.id)
    else { return [] }

    let held = Set((Array(models.values) + closed.map(\.model)).compactMap(\.shellID))

    return shells.filter { !held.contains($0.id) }
  }

  func endShell(_ id: String) async {
    guard let client = try? await AppModel.shared.paneClient(nil) else { return }

    try? await ShellConnection(client: client, id: id).close()
  }

  func endIdleOrphans() async {
    for shell in await detachedShells() where !shell.busy && !shell.attached { await endShell(shell.id) }
  }

  func endClosedShell(agentFirst: Bool = false) async -> Bool {
    let at =
      (agentFirst
        ? closed.lastIndex { entry in
          if case .terminal(let terminal) = entry.model.showing {
            terminal.shellID != nil && terminal.isAgent
          } else {
            false
          }
        } : nil) ?? closed.lastIndex { $0.model.shellID != nil }

    guard let at else { return false }

    await closed.remove(at: at).model.end()?.value

    return true
  }
}
