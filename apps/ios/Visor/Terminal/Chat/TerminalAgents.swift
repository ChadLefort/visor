import Observation
import SwiftUI
import VisorKit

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

  func start(
    _ agent: AgentCLI, in place: AgentPlace, from shell: String?, on member: LinkMember? = nil, _ app: AppModel
  ) {
    app.startTerminal("Couldn't start \(agent.name)", on: member) { client in
      .terminal(try await agent.start(client, in: place, from: shell).id)
    }
  }
}

struct AgentMark: View {
  let agent: AgentCLI
  var size: CGFloat = 18

  var body: some View {
    ProviderMark(provider: agent.mark, size: size)
  }

  static func image(_ agent: AgentCLI) -> Image {
    let renderer = ImageRenderer(content: AgentMark(agent: agent, size: 20))

    renderer.scale = 3

    return renderer.uiImage.map { Image(uiImage: $0).renderingMode(.original) } ?? Image(systemName: "sparkles")
  }
}

struct AgentPlaces: View {
  var here: String?
  let projects: [Project]
  let pick: (AgentPlace) -> Void

  var body: some View {
    Section("Start in") {
      if let here {
        Button(here, systemImage: "folder") { pick(.here) }
      }

      Button("Home", systemImage: "house") { pick(.home) }
    }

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
  @Environment(AppModel.self) private var app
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
      AgentPlaces(here: here, projects: app.dashboard?.projects ?? []) { place in start(agent, place) }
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
