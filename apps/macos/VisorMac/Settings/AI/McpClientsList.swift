import SwiftUI
import VisorKit

struct McpClientsList: View {
  @Environment(AppModel.self) private var app
  @State private var clients = Resource<[McpClient]>()
  @State private var adding = false
  @State private var removing: McpClient?

  var body: some View {
    SettingsList {
      Section {
        if clients.loading { GhostRows(label: "Loading the clients", count: 2, row: .itemToggle) }

        ForEach(clients.value ?? []) { client in
          HStack(spacing: Space.md) {
            VStack(alignment: .leading, spacing: 2) {
              HStack(spacing: Space.xs) {
                Text(client.name).font(.desk(.row, weight: .medium))
                Text(client.tier.title).font(.desk(.tag)).foregroundStyle(Palette.muted)
                  .padding(.horizontal, 6).padding(.vertical, 1)
                  .overlay { Capsule().strokeBorder(Palette.border) }
              }

              Text(used(client)).font(.desk(.caption)).foregroundStyle(Palette.muted)
            }

            Spacer(minLength: Space.md)

            Button("Remove…", systemImage: "trash") { removing = client }
              .buttonStyle(BoardButtonStyle())
              .help("Remove \(client.name)")
          }
          .contextMenu {
            Button("Remove \(client.name)…", systemImage: "trash", role: .destructive) { removing = client }
          }
        }

        Button("Add a client…", systemImage: "plus") { adding = true }.buttonStyle(BoardButtonStyle())
      } header: {
        Text("MCP clients")
      } footer: {
        Text("Each client gets a token that works without signing in. Changing your password removes every client.")
      }
    }
    .overlay {
      if let problem = clients.problem, clients.value == nil {
        ContentUnavailableView("Couldn't load", systemImage: "exclamationmark.triangle", description: Text(problem))
      }
    }
    .task { await load() }
    .sheet(isPresented: $adding) { NewMcpClient { await load() } }
    .confirmationDialog(
      "Remove \(removing?.name ?? "")?",
      isPresented: Binding(get: { removing != nil }, set: { if !$0 { removing = nil } }),
      presenting: removing
    ) { client in
      Button("Remove", role: .destructive) {
        Task {
          await app.attempt("Couldn't remove \(client.name)") { try await $0.revokeMcpClient(client.name) }
          await load()
        }
      }
    } message: { _ in
      Text("Its token stops working at once.")
    }
  }

  private func load() async { await clients.load(app.client) { try await $0.mcpClients() } }

  private func used(_ client: McpClient) -> String {
    let created = "Created \(client.created.formatted(date: .abbreviated, time: .omitted))"

    guard let used = client.lastUsed else { return "\(created) · Never used" }

    return "\(created) · Last used \(used.formatted(.relative(presentation: .named)))"
  }
}

private struct NewMcpClient: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  let added: () async -> Void

  @State private var name = ""
  @State private var tier = McpClient.Tier.act
  @State private var password = ""
  @State private var creating = false
  @State private var problem: String?
  @State private var created: CreatedMcpClient?

  var body: some View {
    if let created { token(created) } else { form }
  }

  private var form: some View {
    DeskSheet("Add an MCP client") {
      SheetField(label: "Client name") {
        TextField("Client name", text: $name, prompt: Text("Claude Code")).boardField()
      }

      SheetField(label: "Access") {
        DeskSegments(label: "Access", selection: $tier, choices: McpClient.Tier.allCases.map { ($0, $0.title) })
      }

      SheetField(label: "Current password") {
        SecureField("Current password", text: $password, prompt: Text(verbatim: "")).textContentType(.password)
          .boardField()
      }

      SheetNote("A token skips sign-in, so this needs your password.", problem: problem)
    } actions: {
      Button("Cancel") { dismiss() }
      Button(creating ? "Creating…" : "Create token") { Task { await create() } }
        .buttonStyle(BoardButtonStyle(prominent: true))
        .keyboardShortcut(.defaultAction)
        .disabled(creating || name.trimmingCharacters(in: .whitespaces).isEmpty || password.isEmpty)
    }
  }

  private func token(_ created: CreatedMcpClient) -> some View {
    let endpoint = app.client.map { created.endpoint(on: $0.server.origin) } ?? ""

    return DeskSheet("Token for \(created.client.name)", width: 480) {
      Label("Copy the token now. Visor won't show it again.", systemImage: "exclamationmark.triangle")
        .font(.desk(.caption))
        .foregroundStyle(Palette.yellow)

      Grid(alignment: .leading, horizontalSpacing: Space.md, verticalSpacing: Space.sm) {
        GridRow {
          Text("Token").foregroundStyle(Palette.muted)
          Text(created.token).font(.mono(.caption)).textSelection(.enabled)
        }
        GridRow {
          Text("Endpoint").foregroundStyle(Palette.muted)
          Text(endpoint).font(.mono(.caption)).textSelection(.enabled)
        }
        GridRow {
          Text("Header").foregroundStyle(Palette.muted)
          Text("Authorization: Bearer \(created.token)").font(.mono(.caption)).textSelection(.enabled)
        }
      }
      .padding(Space.md)
      .deskPanel(Palette.bg, radius: Space.rowRadius)
    } actions: {
      Button("Copy token", systemImage: "doc.on.doc") { Clipboard.copy(created.token) }
      Button("Done") { dismiss() }
        .buttonStyle(BoardButtonStyle(prominent: true))
        .keyboardShortcut(.defaultAction)
    }
  }

  private func create() async {
    guard let client = app.client else { return }

    creating = true
    problem = nil

    defer { creating = false }

    do {
      created = try await client.createMcpClient(
        name.trimmingCharacters(in: .whitespaces), tier: tier, password: password)
      password = ""
      await added()
    } catch {
      problem = error.localizedDescription
    }
  }
}
