import SwiftUI
import VisorKit

struct JiraKeyProjectsView: View {
  let keys: [String]
  let links: [String: [String]]
  let workflows: [String: String]
  let projects: [Project]?
  let workflowChoices: [WorkflowName]
  let disabled: Bool
  let onLinkChange: ([String: [String]]) -> Void
  let onWorkflowChange: ([String: String]) -> Void

  var body: some View {
    VStack(alignment: .leading, spacing: Space.sm) {
      Text("Project keys Visor links")
        .font(.system(size: 14.5))
        .foregroundStyle(Palette.text)

      VStack(alignment: .leading, spacing: Space.sm) {
        ForEach(keys, id: \.self) { key in
          keyRow(key)
        }
      }

      Text("A ticket starts in its key's first project.")
        .font(.system(size: 12.5))
        .foregroundStyle(Palette.dim)
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .padding(.vertical, Space.xxs)
  }

  private func keyRow(_ key: String) -> some View {
    let linked = links[key] ?? []
    let allProjects = projects ?? []
    let available = allProjects.filter { !linked.contains($0.path) }
    let note = Self.keyNote(linked: linked, projects: projects)

    return VStack(alignment: .leading, spacing: Space.xxs) {
      HStack(alignment: .center, spacing: Space.md) {
        Text(key)
          .font(.mono(12, weight: .medium))
          .foregroundStyle(Palette.muted)
          .padding(.horizontal, 8)
          .padding(.vertical, 4)
          .background(Palette.panelDark, in: .rect(cornerRadius: 6))
          .overlay(RoundedRectangle(cornerRadius: 6).strokeBorder(CardLook.hairline, lineWidth: 1))
          .frame(minWidth: 56, alignment: .leading)

        WrappingRow(spacing: Space.xs) {
          ForEach(linked, id: \.self) { path in
            projectChip(path: path, projects: allProjects) {
              updateLinks(key: key, paths: linked.filter { $0 != path })
            }
          }

          Menu {
            ForEach(available) { project in
              Button(project.name) {
                updateLinks(key: key, paths: linked + [project.path])
              }
            }
          } label: {
            Label("Project", systemImage: "plus")
              .font(.system(size: 12.5, weight: .medium))
              .foregroundStyle(Palette.muted)
          }
          .menuStyle(.borderlessButton)
          .menuIndicator(.hidden)
          .fixedSize()
          .padding(.horizontal, 10)
          .padding(.vertical, 5)
          .background(Palette.text.opacity(0.06), in: .capsule)
          .overlay(Capsule().strokeBorder(CardLook.hairline, lineWidth: 1))
          .disabled(disabled || available.isEmpty)
          .help("Link a project to \(key)")
        }
        .frame(maxWidth: .infinity, alignment: .leading)

        HStack(spacing: Space.xs) {
          Text("Workflow")
            .font(.system(size: 13))
            .foregroundStyle(Palette.dim)
            .fixedSize()
          Picker("Workflow for \(key) tickets", selection: workflowBinding(for: key)) {
            ForEach(workflowChoices) { choice in
              Text(choice.name).tag(choice.id)
            }
          }
          .labelsHidden()
          .frame(width: 136)
          .disabled(disabled)
        }
        .fixedSize()
      }

      if let note {
        Text(note)
          .font(.system(size: 12.5))
          .foregroundStyle(Palette.dim)
          .padding(.leading, 56 + Space.md)
      }
    }
  }

  private func projectChip(path: String, projects: [Project], onRemove: @escaping () -> Void) -> some View {
    let name = projects.first { $0.path == path }?.name ?? URL(filePath: path).lastPathComponent

    return HStack(spacing: 5) {
      Image(systemName: "folder")
        .font(.system(size: 11.5))
        .foregroundStyle(Palette.dim)
      Text(name)
        .font(.system(size: 12.5))
        .foregroundStyle(Palette.text)
        .lineLimit(1)
      Button {
        onRemove()
      } label: {
        Image(systemName: "xmark")
          .font(.system(size: 9.5, weight: .semibold))
          .foregroundStyle(Palette.dim)
      }
      .buttonStyle(.plain)
      .disabled(disabled)
      .help("Remove \(name)")
    }
    .padding(.horizontal, 9)
    .padding(.vertical, 5)
    .background(Palette.panelDark, in: .capsule)
    .overlay(Capsule().strokeBorder(CardLook.hairline, lineWidth: 1))
  }

  private func updateLinks(key: String, paths: [String]) {
    var next = links

    next[key] = paths.isEmpty ? nil : paths
    onLinkChange(next)
  }

  private func workflowBinding(for key: String) -> Binding<String> {
    Binding(
      get: {
        let picked = workflows[key] ?? WorkflowDraft.defaultId

        return workflowChoices.contains { $0.id == picked } ? picked : WorkflowDraft.defaultId
      },
      set: { id in
        var next = workflows

        next[key] = id == WorkflowDraft.defaultId ? nil : id
        onWorkflowChange(next)
      }
    )
  }

  private static func keyNote(linked: [String], projects: [Project]?) -> String? {
    guard let projects else { return nil }

    let gone = linked.filter { path in !projects.contains { $0.path == path } }
    let kept = linked.count - gone.count

    if linked.isEmpty {
      return projects.isEmpty
        ? "Add a project first. Jira tickets start only in a project."
        : "Its tickets don't start until you link a project."
    }

    guard !gone.isEmpty else { return nil }

    let names = gone.map { URL(filePath: $0).lastPathComponent }.joined(separator: ", ")
    let verb = gone.count == 1 ? "isn't a project" : "aren't projects"
    let pronoun = gone.count == 1 ? "it" : "them"

    return kept > 0
      ? "\(names) \(verb) anymore, so tickets skip \(pronoun)."
      : "\(names) \(verb) anymore, so its tickets don't start until you link another."
  }
}
