import SwiftUI
import VisorKit

struct McpServersView: View {
  enum Part: String, CaseIterable {
    case web, tools, skills, servers, clients

    var title: String {
      switch self {
      case .web: "Web"
      case .tools: "Tools"
      case .skills: "Skills"
      case .servers: "Servers"
      case .clients: "Clients"
      }
    }

    var lists: Bool { self == .tools || self == .skills || self == .servers }
  }

  @Environment(AppModel.self) private var app
  @Environment(\.pageColumnSpec) private var column
  let store: SettingsStore
  @AppStorage("settings.capabilities.part") private var part = Part.tools
  private var capabilities: Cached<Capabilities> { app.queries[CapabilitiesService.capabilities] }
  @State private var query = ""

  var body: some View {
    VStack(spacing: 0) {
      HStack(spacing: Space.md) {
        DeskSegments(label: "Show", selection: $part, choices: Part.allCases.map { ($0, $0.title) }, tabs: true)

        if part.lists {
          DeskSearchField(prompt: "Find \(part.title.lowercased())", text: $query, width: 220, height: 36)
        }

        Spacer(minLength: 0)
      }
      .padding(.top, Space.md)
      .padding(.bottom, Space.sm)
      .pageColumnWidth(column.width, side: column.side)

      switch part {
      case .web: WebSearchView(store: store)
      case .tools: tools
      case .skills: skills
      case .servers: servers
      case .clients: McpClientsList()
      }
    }
    .task { await load() }
    .task(id: connecting) {
      guard connecting else { return }

      await capabilities.poll(every: McpServer.connectingPoll, while: connecting)
    }
  }

  private var connecting: Bool { capabilities.value?.mcpServers.contains { $0.status == .connecting } == true }

  private func load() async {
    async let settings: Void = store.load(app.queries)
    async let read: Void = capabilities.load()

    _ = await (settings, read)
  }

  // MARK: Tools

  private var tools: some View {
    let off = Set(store.names(Self.disabledTools))
    let shown = (capabilities.value?.tools ?? []).filter { matches($0.name, $0.description) }

    return CapabilityList(resource: capabilities, empty: shown.isEmpty ? "No tools match" : nil) {
      ForEach([false, true], id: \.self) { deferred in
        let mine = shown.filter { $0.deferred == deferred }
        let total = mine.filter { $0.required || !off.contains($0.name) }.reduce(0) { $0 + $1.tokens }

        if !mine.isEmpty {
          Section {
            ForEach(mine) { tool in
              if tool.required {
                HStack(spacing: Space.md) {
                  CapabilityRow(name: tool.name, about: tool.description, tokens: tool.tokens)
                  Image(systemName: "lock").font(.system(size: 13)).foregroundStyle(Palette.dim)
                    .hint("Always on: Visor needs it.")
                }
                .help("Stages or other tools need it, so it stays on.")
              } else {
                Toggle(isOn: turn(tool.name, in: Self.disabledTools, off: off)) {
                  CapabilityRow(name: tool.name, about: tool.description, tokens: tool.tokens)
                }
                .help(tool.description)
              }
            }
          } header: {
            Text(deferred ? "Loaded on demand" : "Sent with every chat")
          } footer: {
            Text("\(Self.compact(total)) tokens \(deferred ? "once agents ask for them" : "with every chat") while on.")
          }
        }
      }
    }
  }

  // MARK: Skills

  private var skills: some View {
    let off = Set(store.names(Self.disabledSkills))
    let shown = (capabilities.value?.skills ?? []).filter { matches($0.name, $0.description) }

    return CapabilityList(resource: capabilities, empty: shown.isEmpty ? "No skills match" : nil) {
      Section {
        ForEach(shown) { skill in
          HStack(spacing: Space.md) {
            CapabilityRow(
              name: skill.name, about: skill.description, tokens: skill.tokens, badge: skill.bundled ? "Bundled" : nil)

            Toggle("Slash only", isOn: slashOnly(skill))
              .toggleStyle(BoardChipToggleStyle())
              .help("Keep it out of the agent's list, so only /\(skill.name) runs it")

            Toggle(skill.name, isOn: turn(skill.name, in: Self.disabledSkills, off: off))
              .toggleStyle(BoardSwitchStyle())
          }
          .contextMenu {
            Button("Show in Finder", systemImage: "folder") {
              NSWorkspace.shared.activateFileViewerSelecting([URL(filePath: skill.path)])
            }
          }
        }
      } footer: {
        Text("Skills the agent can pick up by itself. Slash only keeps one out of its list, so only /name runs it.")
      }
    }
  }

  // MARK: MCP servers

  private var servers: some View {
    let off = Set(store.names(Self.disabledMcpServers))
    let shown = (capabilities.value?.mcpServers ?? []).filter { matches($0.name, $0.description) }

    return CapabilityList(resource: capabilities, empty: shown.isEmpty ? "No servers in ~/.pi/agent/mcp.json" : nil) {
      Section {
        ForEach(shown) { server in
          Toggle(isOn: turn(server.name, in: Self.disabledMcpServers, off: off)) {
            VStack(alignment: .leading, spacing: 2) {
              HStack(spacing: Space.xs) {
                Text(server.name).font(.mono(13))
                Text(server.transport).font(.system(size: 11)).foregroundStyle(Palette.dim)
              }

              if !server.description.isEmpty { Text(server.description).foregroundStyle(Palette.muted) }

              HStack(spacing: Space.xs) {
                Circle().fill(Self.statusColor(server.status)).frame(width: 7, height: 7)
                Text(server.summary).foregroundStyle(server.status == .error ? Palette.red : Palette.muted)
              }

              if let error = server.error { Text(error).foregroundStyle(Palette.red) }
            }
          }
        }
      } footer: {
        Text("The servers in ~/.pi/agent/mcp.json. One turned off isn't started, and its tools aren't offered.")
      }
    }
  }

  // MARK: Turning things on and off

  private static let disabledTools = "disabledTools"
  private static let disabledSkills = "disabledSkills"
  private static let disabledMcpServers = SettingKey.disabledMcpServers.rawValue

  private func turn(_ name: String, in key: String, off: Set<String>) -> Binding<Bool> {
    Binding(
      get: { !off.contains(name) },
      set: { on in
        let next = McpServer.disabled(Array(off).sorted(), turning: name, on: on)

        Task {
          await store.save(app.queries, named: key, next.isEmpty ? nil : .array(next.map(JSONValue.string)))
          await capabilities.refresh()
        }
      }
    )
  }

  private func slashOnly(_ skill: Capabilities.Skill) -> Binding<Bool> {
    Binding(
      get: { skill.manualOnly },
      set: { on in
        Task {
          guard
            let next = await app.attempt(
              "Couldn't change \(skill.name)", { try await $0.setSkill(skill.name, slashOnly: on) })
          else { return }

          app.queries.set(CapabilitiesService.capabilities, next)
        }
      }
    )
  }

  private func matches(_ texts: String...) -> Bool {
    let term = query.trimmingCharacters(in: .whitespaces)

    return term.isEmpty || texts.contains { $0.localizedCaseInsensitiveContains(term) }
  }

  fileprivate static func compact(_ tokens: Double) -> String {
    tokens.formatted(.number.notation(.compactName).precision(.significantDigits(2)))
  }

  private static func statusColor(_ status: McpServer.Status) -> Color {
    switch status {
    case .connected: Palette.green
    case .connecting: Palette.yellow
    case .error: Palette.red
    case .off, .unknown: Palette.dim
    }
  }
}

private struct CapabilityList<Content: View>: View {
  let resource: Cached<Capabilities>
  let empty: String?
  @ViewBuilder let content: Content

  var body: some View {
    SettingsList {
      if resource.loading { GhostSections(label: "Loading the list", rows: [5]) }

      content
    }
    .overlay {
      if let problem = resource.problem, resource.value == nil {
        ContentUnavailableView("Couldn't load", systemImage: "exclamationmark.triangle", description: Text(problem))
      } else if !resource.loading, let empty {
        ContentUnavailableView(empty, systemImage: "magnifyingglass")
      }
    }
  }
}

private struct CapabilityRow: View {
  let name: String
  let about: String
  let tokens: Double
  var badge: String?

  var body: some View {
    VStack(alignment: .leading, spacing: 2) {
      HStack(spacing: Space.xs) {
        Text(name).font(.mono(13))

        if let badge { Text(badge).font(.system(size: 11)).foregroundStyle(Palette.dim) }

        Text("\(McpServersView.compact(tokens)) tokens").font(.system(size: 11)).foregroundStyle(Palette.dim)
      }

      Text(about).foregroundStyle(Palette.muted).lineLimit(1)
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }
}
