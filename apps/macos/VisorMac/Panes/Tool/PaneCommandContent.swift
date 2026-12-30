import AppKit
import VisorKit

extension PaneCommandRunner {
  enum Filling {
    case picker, chat
    case pages([Route])
    case terminal(id: String, place: PaneShellPlace)

    var shellID: String? {
      if case .terminal(let id, _) = self { id } else { nil }
    }
  }

  func filling(_ command: PaneCommand, beside: PaneID?) async throws -> Filling {
    switch command.content {
    case nil: return .picker
    case .chat: return .chat
    case .terminal:
      guard let client = app.client else { throw PaneRefusal("Visor is not reachable.") }

      let place = terminalPlace(directory: command.directory, beside: beside)

      return .terminal(id: try await startAgentShell(client, at: place), place: place)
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
      let path = command.path ?? ""

      if case .chat(let key) = DeepLink.fromPath(path), app.conversation(key) == nil {
        throw PaneRefusal("There is no conversation \(key).")
      }

      let pages = PaneRoutes.pages(path, app: app)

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

  func discard(_ filling: Filling) {
    guard let id = filling.shellID else { return }

    Task { await store.endShell(id) }
  }

  func fill(_ pane: PaneID, with filling: Filling) {
    switch filling {
    case .picker: break
    case .pages(let pages): store.fill(pane, with: pages)
    case .terminal(let id, let place):
      store.models[pane]?.show(.terminal(TerminalPaneModel(shell: id, in: place, agent: true, proven: false)))
    case .chat: store.models[pane]?.showNewChat()
    }
  }

  private func terminalPlace(directory: String?, beside: PaneID?) -> PaneShellPlace {
    if let directory { return .folder(directory) }

    if let model = beside.flatMap({ store.models[$0] }), model.isPage,
      case .conversation(let key) = app.pages(in: model).last
    {
      return app.shellPlace(of: key)
    }

    return .home
  }

  private func startAgentShell(_ client: VisorClient, at place: PaneShellPlace) async throws -> String {
    do {
      return try await ShellConnection.startPaneShell(client, in: place, host: PaneInstall.id, agent: true)
    } catch let error as VisorError where error.status == 409 {
      guard await store.endClosedShell(agentFirst: true) else { throw PaneRefusal(error.message) }

      do {
        return try await ShellConnection.startPaneShell(client, in: place, host: PaneInstall.id, agent: true)
      } catch let retry as VisorError {
        throw PaneRefusal(retry.message)
      }
    } catch let error as VisorError {
      throw PaneRefusal(error.message)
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

    await app.sites.refresh(app.queries)

    return Site.listed(url, in: app.sites.listed).map { $0.site.at($0.address) } ?? typed
  }
}
