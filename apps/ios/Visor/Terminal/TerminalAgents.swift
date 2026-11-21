import Observation
import SwiftUI
import VisorKit

/// The agent CLIs on Visor's machine, read once and kept for every terminal.
@Observable
final class TerminalAgents {
  static let shared = TerminalAgents()

  private(set) var installed: [AgentCLI] = []
  @ObservationIgnored private var loaded = false

  func load(_ app: AppModel) async {
    guard !loaded, let client = app.client else { return }

    if let read = try? await AgentCLI.installed(client) {
      installed = read
      loaded = true
    }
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

/// An agent's mark: its provider's, or Pi's π in the accent.
struct AgentMark: View {
  let agent: AgentCLI
  var size: CGFloat = 18

  var body: some View {
    if agent.mark == "pi" {
      Text("π").font(.mono(size * 1.05, weight: .bold)).foregroundStyle(Palette.accent).frame(width: size, height: size)
    } else {
      ProviderMark(provider: agent.mark, size: size)
    }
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
  @Environment(AppModel.self) private var app
  let session: TerminalSession
  var rex: RexWorkspace?
  @State private var agents = TerminalAgents.shared

  var body: some View {
    if !agents.installed.isEmpty {
      Grid(horizontalSpacing: 8, verticalSpacing: 8) {
        ForEach(Array(stride(from: 0, to: agents.installed.count, by: 3)), id: \.self) { start in
          GridRow {
            ForEach(agents.installed[start..<min(start + 3, agents.installed.count)]) { tile($0) }

            ForEach(0..<max(0, start + 3 - agents.installed.count), id: \.self) { _ in Color.clear.frame(height: 1) }
          }
        }
      }
    }
  }

  private var here: String? {
    if let rex {
      return rex.current.map {
        "Beside \($0.window.panes[$0.index].label.isEmpty ? "this pane" : $0.window.panes[$0.index].label)"
      }
    }

    return session.folder.map { "Here · \(($0 as NSString).lastPathComponent)" }
  }

  private func tile(_ agent: AgentCLI) -> some View {
    Menu {
      AgentPlaces(here: here) { place in start(agent, place) }
    } label: {
      VStack(spacing: 6) {
        AgentMark(agent: agent)
        Text("New \(agent.name)").font(.mono(11, weight: .medium)).foregroundStyle(Palette.text).lineLimit(1)
          .minimumScaleFactor(0.75)
      }
      .frame(maxWidth: .infinity, minHeight: 58)
      .padding(.horizontal, 4)
      .background(Palette.panelLight.opacity(0.7), in: .rect(cornerRadius: 14))
    }
    .buttonStyle(.plain)
    .accessibilityLabel("New \(agent.name)")
    .accessibilityHint("Asks where it starts, then opens a terminal running it")
  }

  private func start(_ agent: AgentCLI, _ place: AgentPlace) {
    session.panelOpen = false

    if let rex {
      rex.run(RexAction(.newAgent, agent: agent.id, place: place), app)
    } else {
      var from: String?

      if case .shell(let id) = session.source { from = id }

      agents.start(agent, in: place, from: from, app)
    }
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
