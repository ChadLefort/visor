import SwiftUI
import VisorKit

struct JiraKeySection: View {
  @Environment(AppModel.self) private var app
  let store: SettingsStore

  var body: some View {
    let keys = keys

    if !keys.isEmpty {
      Section {
        ForEach(keys, id: \.self) { key in row(key) }
      } header: {
        Text("Jira project keys")
      } footer: {
        Text("A key's tickets start in the projects linked to it, following the workflow picked for it.")
      }
    }
  }

  private func row(_ key: String) -> some View {
    let linked = links[key] ?? []
    let projects = app.dashboard?.projects ?? []

    return LabeledContent {
      HStack(spacing: Space.sm) {
        Menu {
          ForEach(projects) { project in
            Toggle(
              project.name,
              isOn: Binding(
                get: { linked.contains(project.path) },
                set: { on in
                  link(key, on ? linked + [project.path] : linked.filter { $0 != project.path })
                }))
          }
        } label: {
          Label(linkedNames(linked, projects), systemImage: "folder")
        }
        .fixedSize()
        .disabled(projects.isEmpty)
        .help("The projects \(key) tickets start in")

        Picker("Workflow for \(key) tickets", selection: workflow(key)) {
          ForEach(WorkflowName.all(store.saved)) { Text($0.name).tag($0.id) }
        }
        .labelsHidden()
        .fixedSize()
      }
    } label: {
      Text(key).font(.mono(13))

      if linked.isEmpty {
        Text(
          projects.isEmpty
            ? "Add a project first. Jira tickets start only in a project."
            : "Its tickets don't start until you link a project.")
      }
    }
  }

  private var keys: [String] {
    let boards =
      [store.saved[SettingKey.jiraBoard.rawValue]].compactMap(\.self)
      + (store.saved[SettingKey.jiraBoards.rawValue]?.array ?? [])
    var seen = Set<String>()

    return boards.flatMap { $0["projectKeys"]?.array?.compactMap(\.string) ?? [] }.filter { seen.insert($0).inserted }
  }

  private var links: [String: [String]] {
    (store.saved[SettingKey.jiraProjects.rawValue]?.object ?? [:]).mapValues { $0.array?.compactMap(\.string) ?? [] }
  }

  private func linkedNames(_ linked: [String], _ projects: [Project]) -> String {
    guard !linked.isEmpty else { return "No projects" }

    return linked.map { path in projects.first { $0.path == path }?.name ?? URL(filePath: path).lastPathComponent }
      .joined(separator: ", ")
  }

  private func link(_ key: String, _ paths: [String]) {
    var next = links

    next[key] = paths.isEmpty ? nil : paths

    let value: JSONValue? = next.isEmpty ? nil : .object(next.mapValues { .array($0.map(JSONValue.string)) })

    Task { await store.save(app.queries, named: SettingKey.jiraProjects.rawValue, value) }
  }

  private func workflow(_ key: String) -> Binding<String> {
    let saved = store.saved["jiraWorkflows"]?.object ?? [:]

    return Binding(
      get: {
        let id = saved[key]?.string ?? WorkflowDraft.defaultId

        return WorkflowName.all(store.saved).contains { $0.id == id } ? id : WorkflowDraft.defaultId
      },
      set: { id in
        var next = saved

        next[key] = id == WorkflowDraft.defaultId ? nil : .string(id)

        Task { await store.save(app.queries, named: "jiraWorkflows", next.isEmpty ? nil : .object(next)) }
      }
    )
  }
}
