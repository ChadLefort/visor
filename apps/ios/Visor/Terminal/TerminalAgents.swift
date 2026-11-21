import Observation
import SwiftUI
import VisorKit

/// The agent CLIs on Visor's machine, read once for each Visor and kept for every terminal.
@Observable
final class TerminalAgents {
  static let shared = TerminalAgents()

  private(set) var installed: [AgentCLI] = []
  @ObservationIgnored private var loadedFrom: URL?

  func load(_ app: AppModel) async {
    guard let client = app.client, client.server.origin != loadedFrom else { return }

    installed = []

    // A Visor from before agent terminals has no list, and one that didn't answer is asked again
    // next time, so neither offers an agent.
    guard let read = try? await AgentCLI.installed(client) else { return }

    installed = read
    loadedFrom = client.server.origin
  }

  /// Starts an agent in a new Visor shell and opens it.
  func start(_ agent: AgentCLI, in place: AgentPlace, from shell: String?, _ app: AppModel) {
    guard let client = app.client else { return }

    Task {
      do {
        let started = try await agent.start(client, in: place, from: shell)

        app.path.append(.terminal(started.id))
      } catch {
        app.failure = error.localizedDescription
      }
    }
  }
}

/// An agent's mark, its provider's.
struct AgentMark: View {
  let agent: AgentCLI
  var size: CGFloat = 18

  var body: some View {
    ProviderMark(provider: agent.mark, size: size)
  }

  /// The mark as a picture, for a menu's item, which draws only images.
  static func image(_ agent: AgentCLI) -> Image {
    let renderer = ImageRenderer(content: AgentMark(agent: agent, size: 20))

    renderer.scale = 3

    return renderer.uiImage.map { Image(uiImage: $0).renderingMode(.original) } ?? Image(systemName: "sparkles")
  }
}

/// Where a new agent may start: where the terminal works, home, or one of the owner's projects.
struct AgentPlaces: View {
  @Environment(AppModel.self) private var app
  /// What "here" is, when the terminal on screen has a folder to start in.
  var here: String?
  let pick: (AgentPlace) -> Void

  var body: some View {
    Section("Start in") {
      if let here {
        Button(here, systemImage: "folder") { pick(.here) }
      }

      Button("Home", systemImage: "house") { pick(.home) }
    }

    let projects = app.dashboard?.projects ?? []

    if !projects.isEmpty {
      Section("Projects") {
        ForEach(projects) { project in
          Button(project.name, systemImage: "folder.badge.gearshape") { pick(.project(project.path)) }
        }
      }
    }
  }
}

/// The Agents group's tiles: a new terminal running each agent this machine has, Pi first. A tap
/// asks where it starts.
struct AgentTiles: View {
  /// What "here" is for the terminal on screen, when it has somewhere to start one.
  let here: String?
  let start: (AgentCLI, AgentPlace) -> Void
  @State private var agents = TerminalAgents.shared

  var body: some View {
    if !agents.installed.isEmpty { PanelGrid(items: agents.installed) { tile($0) } }
  }

  private func tile(_ agent: AgentCLI) -> some View {
    Menu {
      AgentPlaces(here: here) { place in start(agent, place) }
    } label: {
      PanelTile(title: "New \(agent.name)", leading: AnyView(AgentMark(agent: agent)))
    }
    .buttonStyle(.plain)
    .accessibilityLabel("New \(agent.name)")
    .accessibilityHint("Asks where it starts, then opens a terminal running it")
  }
}

/// The terminal list's +: a new terminal running an agent, at home or in a project.
struct NewAgentMenu: View {
  @Environment(AppModel.self) private var app
  @State private var agents = TerminalAgents.shared

  var body: some View {
    Menu("New", systemImage: "plus") {
      ForEach(agents.installed) { agent in
        Menu {
          AgentPlaces { place in agents.start(agent, in: place, from: nil, app) }
        } label: {
          Label {
            Text("New \(agent.name)")
          } icon: {
            AgentMark.image(agent)
          }
        }
      }

      Button("New shell at home", systemImage: "apple.terminal") { app.path.append(.terminal("home")) }
    }
    .task { await agents.load(app) }
  }
}
