import Observation
import SwiftUI
import VisorKit

/// The agent CLIs on Visor's machine, read once for each Visor and kept for every terminal.
@Observable
final class TerminalAgents {
  static let shared = TerminalAgents()

  private(set) var installed: [AgentCLI] = []
  @ObservationIgnored private var loadedFrom: URL?

  func load(_ app: AppModel, force: Bool = false) async {
    guard let client = app.client, force || client.server.origin != loadedFrom else { return }

    if client.server.origin != loadedFrom { installed = [] }

    // A Visor from before agent terminals has no list, and one that didn't answer is asked again
    // next time, so neither offers an agent.
    guard let read = try? await AgentCLI.installed(client) else { return }

    installed = read
    loadedFrom = client.server.origin
  }

  func forget() {
    installed = []
    loadedFrom = nil
  }

  func start(_ agent: AgentCLI, in place: AgentPlace, from shell: String?, _ app: AppModel) {
    app.perform("Couldn't start \(agent.name)") { client in
      let started = try await agent.start(client, in: place, from: shell)

      app.path.append(.terminal(started.id))
    }
  }
}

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

struct AgentPlaces: View {
  @Environment(AppModel.self) private var app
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

struct AgentKeys: View {
  let here: String?
  let start: (AgentCLI, AgentPlace) -> Void
  @State private var agents = TerminalAgents.shared

  var body: some View {
    HStack(spacing: 6) {
      ForEach(agents.installed) { key($0) }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }

  private func key(_ agent: AgentCLI) -> some View {
    Menu {
      AgentPlaces(here: here) { place in start(agent, place) }
    } label: {
      AgentMark(agent: agent, size: 20)
        .frame(width: 52, height: 40)
        .keyCap(.rect(cornerRadius: 10))
        .contentShape(.rect)
    }
    .buttonStyle(.plain)
    .accessibilityLabel("New \(agent.name)")
    .accessibilityHint("Asks where it starts, then opens a terminal running it")
  }
}
