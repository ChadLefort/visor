import SwiftUI
import VisorKit

struct McpServersView: View {
  @Environment(AppModel.self) private var app
  let store: SettingsStore
  @State private var servers = Resource<[McpServer]>()

  var body: some View {
    SettingsList {
      if let servers = servers.value, !servers.isEmpty {
        Section {
          ForEach(servers) { row($0) }
        } footer: {
          Text("Add servers on the desktop.")
        }
        .listRowBackground(Palette.panel)
      }
    }
    .overlay {
      if servers.value?.isEmpty == true {
        ContentUnavailableView(
          "No servers", systemImage: "server.rack", description: Text("No servers in ~/.pi/agent/mcp.json."))
      } else {
        ResourceStatus(resource: servers, failure: "Couldn't load")
      }
    }
    .pageTitle("MCP servers")
    .task { await load() }
    .task(id: connecting) {
      guard connecting else { return }

      await servers.poll(app.client, every: McpServer.connectingPoll, while: connecting) { try await $0.mcpServers() }
    }
    .ringRefreshable { await load() }
  }

  private var connecting: Bool { servers.value?.contains { $0.status == .connecting } == true }

  private var disabled: [String] { store.names(.disabledMcpServers) }

  private func row(_ server: McpServer) -> some View {
    HStack(alignment: .top, spacing: 12) {
      VStack(alignment: .leading, spacing: 3) {
        Text(server.name).font(.mono(15))

        if !server.description.isEmpty { Text(server.description).font(.subheadline) }

        Text(server.summary).font(.footnote).foregroundStyle(Palette.muted)

        if let error = server.error { Text(error).font(.footnote).foregroundStyle(Palette.red) }
      }

      Spacer()

      Toggle(server.name, isOn: isOn(server.name)).labelsHidden().disabled(store.snapshot == nil)
    }
  }

  private func isOn(_ name: String) -> Binding<Bool> {
    Binding(
      get: { !disabled.contains(name) },
      set: { on in Task { await turn(name, on: on) } }
    )
  }

  private func turn(_ name: String, on: Bool) async {
    await store.save(app.queries, name, in: .disabledMcpServers, included: !on)
    await servers.load(app.client) { try await $0.mcpServers() }
  }

  private func load() async {
    async let settings: Void = store.load(app.queries)
    async let list: Void = servers.load(app.client) { try await $0.mcpServers() }

    _ = await (settings, list)
  }
}
