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
  @Environment(\.windowVisibility) private var window
  @Environment(\.pageColumnSpec) private var column
  let store: SettingsStore
  @AppStorage("settings.capabilities.part") private var part = Part.tools
  private var capabilities: Cached<Capabilities> { app.queries[CapabilitiesService.capabilities] }
  @State private var query = ""

  var body: some View {
    VStack(spacing: 0) {
      ViewThatFits(in: .horizontal) {
        HStack(spacing: Space.md) {
          parts
          if part.lists { search(width: 220) }
          Spacer(minLength: 0)
        }

        VStack(alignment: .leading, spacing: Space.sm) {
          parts
          if part.lists { search(width: nil) }
        }
      }
      .environment(\.toolbarItemSpaced, true)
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

      await capabilities.poll(every: McpServer.connectingPoll, while: connecting, seen: window.seen)
    }
  }

  private var parts: some View {
    DeskSegments(label: "Show", selection: $part, choices: Part.allCases.map { ($0, $0.title) }, tabs: true)
  }

  private func search(width: CGFloat?) -> some View {
    DeskSearchField(prompt: "Find \(part.title.lowercased())", text: $query, width: width)
  }

  private var connecting: Bool { capabilities.value?.mcpServers.contains { $0.status == .connecting } == true }

  private func load() async {
    async let settings: Void = store.load(app.queries)
    async let read: Void = capabilities.load()

    _ = await (settings, read)
  }

  // MARK: Tools

  private var tools: some View {
    let off = Set(store.names(.disabledTools))
    let shown = (capabilities.value?.tools ?? []).filter { matches($0.name, $0.description) }

    return CapabilityList(resource: capabilities, empty: shown.isEmpty ? "No tools match" : nil) {
      ForEach([false, true], id: \.self) { deferred in
        let mine = shown.filter { $0.deferred == deferred }
        let total = mine.filter { $0.required || !off.contains($0.name) }.reduce(0) { $0 + $1.tokens }

        if !mine.isEmpty {
          Section {
            ForEach(mine) { tool in
              HStack(spacing: Space.md) {
                CapabilityRow(
                  name: tool.name, about: tool.description, tokens: tool.tokens,
                  facts: [
                    (
                      "Loaded",
                      deferred
                        ? "On demand, once an agent asks for it"
                        : "With every chat it applies to, from the first message"
                    ),
                    ("Size", "\(CapabilityRow.compact(tool.tokens)) of the \(CapabilityRow.compact(total)) tokens on"),
                  ])

                if tool.required {
                  Image(systemName: "lock").font(.system(size: 13)).foregroundStyle(Palette.dim)
                    .hint("Always on: Visor needs it.")
                } else {
                  Toggle(tool.name, isOn: turn(tool.name, in: .disabledTools, off: off))
                    .toggleStyle(BoardSwitchStyle())
                }
              }
            }
          } header: {
            Text(deferred ? "Loaded on demand" : "Sent with every chat")
          } footer: {
            Text(
              "\(CapabilityRow.compact(total)) tokens \(deferred ? "once agents ask for them" : "with every chat") while on."
            )
          }
        }
      }
    }
  }

  // MARK: Skills

  private var skills: some View {
    let off = Set(store.names(.disabledSkills))
    let shown = (capabilities.value?.skills ?? []).filter { matches($0.name, $0.description) }

    return CapabilityList(resource: capabilities, empty: shown.isEmpty ? "No skills match" : nil) {
      Section {
        DirectorySetting(store: store, key: .skillsRoot, title: "Skills directory", isRequired: true) {
          await capabilities.refresh()
        }
      } footer: {
        Text(
          "Slash only keeps a skill out of the agent's list, so only its slash command runs it. Press Return to save.")
      }

      BundledSkillsSection(checks: capabilities.value?.bundledSkills ?? []) { await capabilities.refresh() }

      ForEach([true, false], id: \.self) { bundled in
        let mine = shown.filter { $0.bundled == bundled }

        if !mine.isEmpty {
          Section(bundled ? "Bundled with Visor" : "Your own") { ForEach(mine) { row($0, off: off) } }
        }
      }
    }
  }

  private func row(_ skill: Capabilities.Skill, off: Set<String>) -> some View {
    HStack(spacing: Space.md) {
      CapabilityRow(
        name: skill.name, about: skill.description, tokens: skill.manualOnly ? nil : skill.tokens,
        facts: [
          (
            "Loaded",
            skill.manualOnly
              ? "Only when you run /skill:\(skill.name)"
              : "Its description goes with every chat. The skill itself loads when an agent uses it."
          ),
          ("File", TildePath.short(skill.path)),
        ])

      Toggle("Slash only", isOn: slashOnly(skill))
        .toggleStyle(BoardChipToggleStyle())
        .help("Keep it out of the agent's list, so only /\(skill.name) runs it")

      Toggle(skill.name, isOn: turn(skill.name, in: .disabledSkills, off: off))
        .toggleStyle(BoardSwitchStyle())
    }
    .contextMenu {
      Button("Show in Finder", systemImage: "folder") {
        NSWorkspace.shared.activateFileViewerSelecting([URL(filePath: skill.path)])
      }
    }
  }

  // MARK: MCP servers

  private var servers: some View {
    let off = Set(store.names(.disabledMcpServers))
    let shown = (capabilities.value?.mcpServers ?? []).filter { matches($0.name, $0.description) }

    return CapabilityList(resource: capabilities, empty: shown.isEmpty ? "No servers in ~/.pi/agent/mcp.json" : nil) {
      Section {
        ForEach(shown) { server in
          Toggle(isOn: turn(server.name, in: .disabledMcpServers, off: off)) {
            VStack(alignment: .leading, spacing: 2) {
              HStack(spacing: Space.xs) {
                Text(server.name).font(.mono(13))
                Text(server.transport).font(.system(size: 11)).foregroundStyle(Palette.dim)
              }

              if !server.description.isEmpty {
                Text(Capabilities.summary(server.description)).font(.system(size: 12.5)).foregroundStyle(Palette.dim)
              }

              HStack(spacing: Space.xs) {
                Circle().fill(Self.statusColor(server.status)).frame(width: 7, height: 7)
                Text(server.summary).font(.system(size: 12.5)).foregroundStyle(
                  server.status == .error ? Palette.red : Palette.muted)
              }

              if let error = server.error { Text(error).font(.system(size: 12.5)).foregroundStyle(Palette.red) }
            }
          }
        }
      } footer: {
        Text("The servers in ~/.pi/agent/mcp.json. One turned off isn't started, and its tools aren't offered.")
      }
    }
  }

  // MARK: Turning things on and off

  private func turn(_ name: String, in key: SettingKey, off: Set<String>) -> Binding<Bool> {
    Binding(
      get: { !off.contains(name) },
      set: { on in
        Task {
          await store.save(app.queries, name, in: key, included: !on)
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
