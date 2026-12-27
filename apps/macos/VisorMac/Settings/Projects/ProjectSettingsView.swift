import SwiftUI
import VisorKit

struct ProjectSettingsView: View {
  @Environment(AppModel.self) private var app
  let store: SettingsStore
  @State private var cli = Resource<InstalledCli>()

  var body: some View {
    let projects = app.dashboard?.projects ?? []

    SettingsList {
      ProjectListSection(projects: projects)

      RefusedProjects()

      if let cli = cli.value, cli.isOwn || cli.problem != nil { InstalledCliSection(cli: cli) }

      Section {
        DirectorySetting(store: store, key: .cloneFolder, title: "Clone directory", prompt: "~/development")
      } header: {
        Text("Linked instances' work")
      } footer: {
        Text(
          "Work from a linked instance clones missing repositories here. Leave it empty to refuse. Press Return to save."
        )
      }
    }
    .task { await cli.load(app.client) { try await $0.installedCli() } }
  }
}

struct ProjectListSection: View {
  @Environment(AppModel.self) private var app
  let projects: [Project]
  @State private var providers = Resource<[String: String]>()

  var body: some View {
    Section {
      if projects.isEmpty {
        Text("No projects yet. Add a repository, or every repository in a directory like ~/development.")
          .foregroundStyle(Palette.muted)
      }

      ForEach(projects) { ProjectRow(project: $0, provider: providers.value?[$0.path]) }
    } header: {
      HStack(spacing: Space.sm) {
        Text("Projects")
        Text(projects.count, format: .number).font(.system(size: 13)).foregroundStyle(Palette.dim)
        Spacer(minLength: Space.md)
        AddProjectButton(labeled: true)
      }
      .task(id: projects.map(\.path)) { await providers.load(app.client) { try await $0.projectProviders() } }
    } footer: {
      Text("Worktrees sit beside each project unless it names a directory.")
    }
  }
}

private struct ProjectRow: View {
  let project: Project
  let provider: String?
  @State private var editing = false

  var body: some View {
    HStack(spacing: Space.md) {
      ProjectIcon(project: project, size: 20).frame(width: 24)

      SettingsLabel(
        title: project.name,
        detail: project.worktreeFolder.map { "Worktrees in \(TildePath.short($0))" } ?? TildePath.short(project.path)
      )
      .lineLimit(1)
      .truncationMode(.middle)
      .help(project.path)

      if let provider { SettingsTag(text: provider) }

      Button("Edit…") { editing = true }
        .buttonStyle(BoardButtonStyle())
        .accessibilityLabel("Edit \(project.name)")
        .anchoredPopover(isPresented: $editing, arrowEdge: .trailing) { ProjectSheet(project: project) }
    }
    .contextMenu { Button("Edit project…", systemImage: "pencil") { editing = true } }
  }
}

private struct InstalledCliSection: View {
  let cli: InstalledCli

  var body: some View {
    Section("Visor CLI") {
      HStack(spacing: Space.md) {
        Image(systemName: "terminal").font(.system(size: 16)).foregroundStyle(Palette.muted).frame(width: 24)

        SettingsLabel(title: [cli.name, cli.version].compactMap { $0 }.joined(separator: " "), detail: cli.source)

        ForEach(cli.offers, id: \.self) { SettingsTag(text: $0) }
      }

      if let problem = cli.problem { Text(problem).font(.system(size: 13)).foregroundStyle(Palette.yellow) }
    }
  }
}

private struct SettingsTag: View {
  let text: String

  var body: some View {
    Text(text)
      .font(.system(size: 12, weight: .medium))
      .foregroundStyle(Palette.muted)
      .padding(.horizontal, Space.sm)
      .frame(height: 24)
      .background(Palette.text.opacity(0.07), in: .capsule)
      .fixedSize()
  }
}
