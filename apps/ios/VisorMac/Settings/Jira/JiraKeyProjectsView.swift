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
        .font(.system(size: 14.5, weight: .medium))
        .foregroundStyle(Palette.text)

      if !keys.isEmpty {
        Grid(alignment: .leading, horizontalSpacing: Space.sm, verticalSpacing: Space.xs) {
          ForEach(keys, id: \.self) { key in
            keyRows(key)
          }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
      }

      Text("A ticket starts in its key's first project.")
        .font(.system(size: 13))
        .foregroundStyle(Palette.dim)
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .padding(.vertical, Space.xxs)
  }

  @ViewBuilder
  private func keyRows(_ key: String) -> some View {
    let linked = links[key] ?? []
    let allProjects = projects ?? []
    let available = allProjects.filter { !linked.contains($0.path) }
    let note = Self.keyNote(linked: linked, projects: projects)

    GridRow(alignment: .center) {
      Text(key)
        .font(.mono(12, weight: .medium))
        .foregroundStyle(Palette.muted)
        .padding(.horizontal, 8)
        .padding(.vertical, 3)
        .overlay(RoundedRectangle(cornerRadius: 5).strokeBorder(Palette.border, lineWidth: 1))
        .gridColumnAlignment(.leading)

      WrappingRow(spacing: Space.xs) {
        ForEach(linked, id: \.self) { path in
          LinkedProjectChip(
            name: Self.projectName(for: path, in: allProjects),
            disabled: disabled
          ) {
            updateLinks(key: key, paths: linked.filter { $0 != path })
          }
        }

        AddKeyProjectButton(
          projectKey: key,
          available: available,
          disabled: disabled || available.isEmpty
        ) { project in
          updateLinks(key: key, paths: linked + [project.path])
        }
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      .accessibilityElement(children: .contain)
      .accessibilityLabel("\(key) projects")

      HStack(spacing: Space.xs) {
        Text("Workflow")
          .font(.system(size: 13.5))
          .foregroundStyle(Palette.muted)
          .fixedSize()

        KeyWorkflowPicker(
          projectKey: key,
          choices: workflowChoices,
          picked: pickedWorkflow(for: key),
          disabled: disabled
        ) { id in
          var next = workflows

          next[key] = id == WorkflowDraft.defaultId ? nil : id
          onWorkflowChange(next)
        }
      }
      .fixedSize()
      .gridColumnAlignment(.trailing)
    }

    if let note {
      GridRow(alignment: .top) {
        Color.clear
          .frame(width: 0, height: 0)

        Text(note)
          .font(.system(size: 13))
          .foregroundStyle(Palette.muted)
          .fixedSize(horizontal: false, vertical: true)
          .frame(maxWidth: .infinity, alignment: .leading)
          .padding(.bottom, Space.xxs)

        Color.clear
          .frame(width: 0, height: 0)
      }
    }
  }

  private func updateLinks(key: String, paths: [String]) {
    var next = links

    next[key] = paths.isEmpty ? nil : paths
    onLinkChange(next)
  }

  private func pickedWorkflow(for key: String) -> String {
    let picked = workflows[key] ?? WorkflowDraft.defaultId

    return workflowChoices.contains { $0.id == picked } ? picked : WorkflowDraft.defaultId
  }

  private static func repositoryName(_ path: String) -> String {
    path.split(separator: "/").last.map(String.init) ?? path
  }

  private static func projectName(for path: String, in projects: [Project]) -> String {
    projects.first { $0.path == path }?.name ?? repositoryName(path)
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

    let names = gone.map(repositoryName).joined(separator: ", ")
    let verb = gone.count == 1 ? "isn't a project" : "aren't projects"
    let pronoun = gone.count == 1 ? "it" : "them"

    return kept > 0
      ? "\(names) \(verb) anymore, so tickets skip \(pronoun)."
      : "\(names) \(verb) anymore, so its tickets don't start until you link another."
  }
}

private struct LinkedProjectChip: View {
  let name: String
  let disabled: Bool
  let onRemove: () -> Void

  @State private var hoveredRemove = false

  var body: some View {
    HStack(spacing: 6) {
      Image(systemName: "folder")
        .font(.system(size: 12))
        .foregroundStyle(Palette.muted)
        .accessibilityHidden(true)
      Text(name)
        .font(.system(size: 13))
        .foregroundStyle(Palette.text)
        .lineLimit(1)
        .frame(maxWidth: 210, alignment: .leading)
        .fixedSize(horizontal: true, vertical: false)

      Button(action: onRemove) {
        Image(systemName: "xmark")
          .font(.system(size: 10, weight: .semibold))
          .foregroundStyle(hoveredRemove ? Palette.text : Palette.muted)
          .frame(width: 22, height: 22)
          .background(hoveredRemove ? Palette.text.opacity(0.08) : .clear, in: .circle)
          .contentShape(.circle)
      }
      .buttonStyle(.plain)
      .disabled(disabled)
      .onHover { hoveredRemove = $0 }
      .accessibilityLabel("Remove link to \(name)")
      .help("Remove link to \(name)")
    }
    .padding(.leading, 10)
    .padding(.trailing, 4)
    .frame(height: 30)
    .background(Palette.panelDark, in: .capsule)
    .overlay(Capsule().strokeBorder(Palette.border, lineWidth: 1))
    .opacity(disabled ? 0.6 : 1)
  }
}

private struct AddKeyProjectButton: View {
  let projectKey: String
  let available: [Project]
  let disabled: Bool
  let onAdd: (Project) -> Void

  @State private var open = false
  @State private var hovered = false
  @State private var keyed: String?

  var body: some View {
    Button {
      open.toggle()
    } label: {
      HStack(spacing: 5) {
        Image(systemName: "plus")
          .font(.system(size: 11, weight: .medium))
        Text("Project")
          .font(.system(size: 13, weight: .medium))
      }
      .foregroundStyle(disabled ? Palette.dim : hovered ? Palette.text : Palette.muted)
      .padding(.horizontal, 11)
      .frame(height: 30)
      .background(hovered && !disabled ? Palette.text.opacity(0.06) : .clear, in: .capsule)
      .overlay(
        Capsule()
          .strokeBorder(Palette.border, style: StrokeStyle(lineWidth: 1, dash: [3, 3]))
      )
      .contentShape(.capsule)
    }
    .buttonStyle(.plain)
    .disabled(disabled)
    .opacity(disabled ? 0.45 : 1)
    .onHover { hovered = $0 }
    .accessibilityLabel("Link a project to \(projectKey)")
    .help("Link a project to \(projectKey)")
    .anchoredPopover(isPresented: $open, arrowEdge: .bottom) {
      PopoverPanel(width: PopoverWidth.short) {
        PopoverHeading("Link a project to \(projectKey)")

        ForEach(available) { project in
          PopoverRow(project.name, highlighted: keyed == project.path) {
            open = false
            onAdd(project)
          } lead: {
            Image(systemName: "folder")
              .font(.system(size: 13))
              .foregroundStyle(Palette.muted)
          }
        }
      }
      .popoverKeys(
        available.map(\.path),
        highlighted: $keyed,
        close: { open = false },
        choose: { path in
          if let project = available.first(where: { $0.path == path }) {
            open = false
            onAdd(project)
          }
        }
      )
    }
  }
}

private struct KeyWorkflowPicker: View {
  let projectKey: String
  let choices: [WorkflowName]
  let picked: String
  let disabled: Bool
  let onChange: (String) -> Void

  @State private var open = false
  @State private var keyed: String?

  private var label: String {
    choices.first { $0.id == picked }?.name ?? "Default"
  }

  var body: some View {
    Button {
      open.toggle()
    } label: {
      HStack(spacing: Space.xs) {
        Text(label)
          .foregroundStyle(Palette.text)
          .lineLimit(1)
          .frame(maxWidth: .infinity, alignment: .leading)
        Image(systemName: "chevron.down")
          .font(.system(size: 10.5, weight: .semibold))
          .foregroundStyle(Palette.dim)
      }
      .font(.system(size: 13.5, weight: .medium))
      .padding(.horizontal, 12)
      .frame(width: 164, height: 34)
      .boardCapsule(prominent: false, pressed: false)
    }
    .buttonStyle(.plain)
    .disabled(disabled)
    .opacity(disabled ? 0.55 : 1)
    .accessibilityLabel("Workflow for \(projectKey) tickets")
    .accessibilityValue(label)
    .anchoredPopover(isPresented: $open, arrowEdge: .bottom) {
      PopoverPanel(width: PopoverWidth.short) {
        ForEach(choices) { choice in
          PopoverRow(
            choice.name,
            selected: choice.id == picked,
            highlighted: keyed == choice.id
          ) {
            open = false
            if choice.id != picked { onChange(choice.id) }
          }
        }
      }
      .popoverKeys(
        choices.map(\.id),
        highlighted: $keyed,
        close: { open = false },
        choose: { id in
          open = false
          if id != picked { onChange(id) }
        }
      )
    }
  }
}
