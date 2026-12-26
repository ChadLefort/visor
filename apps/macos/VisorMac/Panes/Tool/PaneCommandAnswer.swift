import AppKit
import VisorKit

extension PaneCommandRunner {
  func answer(for workspace: PaneWorkspace? = nil, changed: PaneID? = nil) -> PanesAnswer {
    let home = changed.flatMap { changed in store.workspaces.first { $0.panes.contains(changed) } }
    let workspace = workspace ?? home ?? store.shown
    let frames = workspace.frames(in: store.bounds).panes
    let docked = workspace.panes.map {
      ($0, PanesAnswer.Frame(workspace.maximized == $0 ? store.bounds : frames[$0] ?? .zero, in: store.bounds))
    }
    let floating = store.floating.map { floated in
      let screen = NSScreen.screens.first { $0.frame.intersects(floated.frame) }?.frame ?? floated.frame
      let flipped = floated.frame.offsetBy(
        dx: 0, dy: screen.maxY + screen.minY - floated.frame.maxY - floated.frame.minY)

      return (floated.pane, PanesAnswer.Frame(flipped, in: screen))
    }

    if let changed { PanePulse.shared.beat(changed) }

    return PanesAnswer(
      window: Host.current().localizedName ?? "Mac",
      workspace: PanesAnswer.Workspace(id: workspace.id, name: store.tabLabel(workspace)),
      workspaces: store.workspaces.map {
        PanesAnswer.Workspace(id: $0.id, name: store.tabLabel($0), panes: $0.panes.count)
      },
      panes: (docked + floating).enumerated().compactMap { at, placed in
        let (pane, frame) = placed

        guard let model = store.models[pane] else { return nil }

        let (kind, detail) = described(model)
        let floats = store.floats(pane)

        return PanesAnswer.Pane(
          id: pane, number: at + 1, kind: kind, title: title(of: model), detail: detail, frame: frame,
          focused: floats
            ? store.keyed == pane : store.keyed == nil && workspace.id == store.shownID && workspace.focused == pane,
          maximized: workspace.maximized == pane, floating: floats)
      }, changed: changed)
  }

  private func title(of model: PaneModel) -> String {
    if case .rex(let rex) = model.showing { return rex.title }

    let pages = app.pages(in: model)

    if model.isPage, model.published(at: pages.count) == nil, case .conversation(let key) = pages.last,
      let summary = app.conversation(key)?.summary, !summary.isEmpty
    {
      return summary
    }

    return app.face(of: model).title
  }

  private func described(_ model: PaneModel) -> (PanesAnswer.Pane.Kind, String?) {
    switch model.showing {
    case .empty: return (.empty, nil)
    case .newChat: return (.chat, nil)
    case .terminal(let terminal): return (.terminal, terminal.subtitle)
    case .rex(let rex): return (.rex, rex.subtitle)
    case .browser(let browser): return (.page, browser.session.shown?.address.map(PanesAnswer.address))
    case .tools(let tools): return (.place, tools.subtitle)
    case .device(let device): return (.place, device.deviceName ?? device.deviceId)
    case .vmDesktop(let desktop): return (.place, desktop.title)
    case .page:
      switch app.pages(in: model).last {
      case .conversation(let key): return (.conversation, key)
      case .site(let site, _): return (.page, (site.address ?? URL(string: site.localUrl)).map(PanesAnswer.address))
      case .editor(let directory, let file, _), .file(let directory, let file):
        return (.file, (directory.path as NSString).appendingPathComponent(file))
      case let page?:
        switch page {
        case .jiraIssue, .pull, .run, .server, .newChat, .linked: return (.link, PaneRoutes.path(page))
        default: return (.place, nil)
        }
      case nil: return (.place, nil)
      }
    }
  }
}
