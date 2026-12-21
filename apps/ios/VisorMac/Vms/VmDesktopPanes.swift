import VisorKit

extension PaneStore {
  func openVmDesktop(folder: String, name: String, from source: PaneID? = nil) {
    let all = workspaces.flatMap(\.panes) + floating.map(\.pane)

    if let existing = all.first(where: { id in
      if case .vmDesktop(let desktop) = models[id]?.showing { desktop.folder == folder } else { false }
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

    models[created]?.show(VmDesktopPaneModel(folder: folder, name: name))
  }
}
