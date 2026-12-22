import SwiftUI
import VisorKit

enum SetupStep: String, CaseIterable, Identifiable {
  case you, appearance, models, tools, projects, skills, permissions, done

  var id: Self { self }

  static var allCases: [SetupStep] {
    let shared = SetupStepWords.all.compactMap { SetupStep(rawValue: $0.id) }

    return shared.filter { $0 != .done } + [.permissions] + shared.filter { $0 == .done }
  }

  var title: String { words.title }
  var heading: String { words.heading }
  var lead: String { words.lead }

  private var words: (title: String, heading: String, lead: String) {
    guard self != .permissions else {
      return (
        "Permissions", "Let Visor work on this Mac",
        "Turn on what you'll use. Each button opens the right place in System Settings, with a guide beside it."
      )
    }

    let shared = SetupStepWords.all.first { $0.id == rawValue }

    return (shared?.title ?? "", shared?.heading ?? "", shared?.lead ?? "")
  }
}

@MainActor
@Observable
final class SetupDraft {
  var name = ""
  let tools = Resource<[ToolCheck]>()
  let skills = Resource<SkillChecks>()
  var linked: LinkedTool?
  var declined: Set<String> = []

  func save(_ step: SetupStep, app: AppModel) async -> Bool {
    switch step {
    case .you:
      let typed = name.trimmingCharacters(in: .whitespacesAndNewlines)

      guard !typed.isEmpty, typed != app.owner?.name else { return true }

      return await app.attempt("Couldn't save your name") { _ = try await $0.rename(owner: typed) } != nil
    case .skills:
      let install = (skills.value?.skills ?? []).filter { !$0.installed && !declined.contains($0.name) }.map(\.name)

      guard !install.isEmpty else { return true }

      return await app.attempt("Couldn't install the skills") { client in
        skills.set(try await client.installSetupSkills(install))
      } != nil
    default: return true
    }
  }
}

struct SetupStepBody: View {
  @Environment(AppModel.self) private var app
  let step: SetupStep
  @Bindable var draft: SetupDraft
  let logins: ModelLogins
  let edit: (SetupStep) -> Void

  var body: some View {
    switch step {
    case .you: you
    case .appearance: SettingsList { ThemeGrid() }
    case .models: ModelProvidersView(logins: logins)
    case .tools: SetupTools(draft: draft)
    case .projects: SetupProjects()
    case .skills: SetupSkills(draft: draft)
    case .permissions: PermissionsList(layout: .tiles)
    case .done: SetupReady(draft: draft, logins: logins, edit: edit)
    }
  }

  private var you: some View {
    HStack(spacing: Space.xl) {
      AccountAvatar(owner: app.owner, size: 88)

      VStack(alignment: .leading, spacing: Space.xs) {
        Text("Your name").sectionLabel()

        TextField("Your name", text: $draft.name, prompt: Text("Your name"))
          .textContentType(.name)
          .boardField()

        Text("Visor shows it, and your photo from Settings, Account, on every device.")
          .font(.system(size: 12.5)).foregroundStyle(Palette.dim)
      }
    }
    .padding(Space.xxl)
    .boardCard()
  }
}

private struct SetupTools: View {
  @Environment(AppModel.self) private var app
  let draft: SetupDraft

  var body: some View {
    VStack(alignment: .leading, spacing: Space.md) {
      if let linked = draft.linked {
        Text(
          linked.addToPath.map {
            "Linked \(linked.path). Add \($0.line) to \($0.profile), then open a new Terminal window."
          } ?? "Linked \(linked.path)."
        )
        .font(.system(size: 13)).foregroundStyle(Palette.green)
      }

      SetupCard(draft.tools.value ?? []) { check in
        SetupToolRow(check: check) { await link(check) }
      }
      .overlay { SetupLoading(resource: draft.tools) }

      Button("Check Again", systemImage: "arrow.clockwise") {
        Task { await draft.tools.load(app.client) { try await $0.setupTools() } }
      }
      .buttonStyle(BoardButtonStyle())
    }
    .task { await draft.tools.load(app.client) { try await $0.setupTools() } }
  }

  private func link(_ check: ToolCheck) async {
    await app.attempt("Couldn't link \(check.tool)") { client in
      draft.linked = try await client.linkSetupTool(check.tool)
      draft.tools.set(try await client.setupTools())
    }
  }
}

private struct SetupToolRow: View {
  let check: ToolCheck
  let link: () async -> Void

  var body: some View {
    HStack(spacing: Space.md) {
      mark.frame(width: 24, height: 24)

      VStack(alignment: .leading, spacing: 3) {
        HStack(spacing: Space.xs) {
          Text(check.tool).font(.mono(14, weight: .semibold)).foregroundStyle(Palette.text)

          if let version = check.version { Text(version).font(.system(size: 12)).foregroundStyle(Palette.dim) }
        }

        if let fix = check.fix, !check.ready {
          Text(fix).font(.mono(12)).foregroundStyle(Palette.muted).textSelection(.enabled).lineLimit(2)
        }
      }
      .frame(maxWidth: .infinity, alignment: .leading)

      if check.linkable == true {
        Button("Use in Terminal Too", systemImage: "terminal") { Task { await link() } }
          .buttonStyle(BoardButtonStyle())
      }

      Text(status).font(.system(size: 12, weight: .semibold)).foregroundStyle(tone)
        .padding(.horizontal, Space.sm).frame(height: 26)
        .background(tone.opacity(0.14), in: .capsule)
    }
  }

  @ViewBuilder
  private var mark: some View {
    switch check.tool {
    case "gh": BrandMark.github.image.resizable().renderingMode(.template).scaledToFit().foregroundStyle(Palette.text)
    case "jira": BrandMark.jira.image.resizable().renderingMode(.template).scaledToFit().foregroundStyle(Palette.text)
    case "visor": MascotMark(halo: 0)
    default:
      Image(systemName: "point.3.connected.trianglepath.dotted").font(.system(size: 17)).foregroundStyle(Palette.muted)
    }
  }

  private var status: String {
    if !check.installed { return "Not installed" }

    if check.signedIn == false { return "Signed out" }

    return check.bundled == true ? "From the app" : "Ready"
  }

  private var tone: Color {
    if !check.installed { return Palette.red }

    return check.signedIn == false ? Palette.yellow : Palette.green
  }
}

private struct SetupProjects: View {
  @Environment(AppModel.self) private var app

  var body: some View {
    let projects = app.dashboard?.projects ?? []

    if projects.isEmpty {
      ContentUnavailableView(
        "No projects yet", systemImage: "folder.badge.plus",
        description: Text("Start a chat in a folder, or add one from Work, and Visor keeps it as a project.")
      )
      .padding(.vertical, Space.xl)
      .boardCard()
    } else {
      SetupCard(projects) { project in
        HStack(spacing: Space.md) {
          Image(systemName: "folder").font(.system(size: 16, weight: .light)).foregroundStyle(Palette.muted)
            .frame(width: 24)

          VStack(alignment: .leading, spacing: 3) {
            Text(project.name).font(.system(size: 14.5, weight: .semibold)).foregroundStyle(Palette.text)
            Text((project.path as NSString).abbreviatingWithTildeInPath).font(.system(size: 12.5))
              .foregroundStyle(Palette.dim).lineLimit(1).truncationMode(.middle)
          }
        }
      }
    }
  }
}

private struct SetupSkills: View {
  @Environment(AppModel.self) private var app
  @Bindable var draft: SetupDraft

  var body: some View {
    VStack(alignment: .leading, spacing: Space.md) {
      if let folder = draft.skills.value?.folder {
        Text("Installs into \((folder as NSString).abbreviatingWithTildeInPath)").font(.system(size: 12.5))
          .foregroundStyle(Palette.dim)
      }

      SetupCard(draft.skills.value?.skills ?? []) { skill in
        Toggle(isOn: chosen(skill)) {
          VStack(alignment: .leading, spacing: 3) {
            Text(skill.name).font(.mono(14, weight: .semibold)).foregroundStyle(Palette.text)
            Text(skill.error ?? skill.description).font(.system(size: 12.5))
              .foregroundStyle(skill.error == nil ? Palette.muted : Palette.red).lineLimit(2)
          }
        }
        .toggleStyle(SetupCheckStyle())
        .disabled(skill.installed)
      }
      .overlay { SetupLoading(resource: draft.skills) }
    }
    .task { await draft.skills.load(app.client) { try await $0.setupSkills() } }
  }

  private func chosen(_ skill: SkillCheck) -> Binding<Bool> {
    Binding {
      skill.installed || !draft.declined.contains(skill.name)
    } set: { on in
      if on { draft.declined.remove(skill.name) } else { draft.declined.insert(skill.name) }
    }
  }
}

private struct SetupReady: View {
  @Environment(AppModel.self) private var app
  let draft: SetupDraft
  let logins: ModelLogins
  let edit: (SetupStep) -> Void

  var body: some View {
    let connected = logins.status.value?.connected ?? []
    let tools = draft.tools.value ?? []
    let skills = draft.skills.value?.skills ?? []

    VStack(spacing: 0) {
      line(.you, "person.crop.circle", app.owner?.name ?? draft.name)
      line(.appearance, "paintpalette", ThemeStore.shared.theme.name)
      line(
        .models, "cpu", connected.isEmpty ? "No model signed in" : connected.map(\.name).formatted(.list(type: .and)))
      line(.tools, "terminal", tools.isEmpty ? "Not checked" : "\(tools.filter(\.ready).count) of \(tools.count) ready")
      line(.projects, "folder", "\(app.dashboard?.projects?.count ?? 0) projects")
      line(
        .skills, "sparkles",
        skills.isEmpty ? "Not checked" : "\(skills.filter(\.installed).count) of \(skills.count) installed")
    }
    .padding(.vertical, Space.xs)
    .deskPanel(radius: 18)
  }

  private func line(_ step: SetupStep, _ symbol: String, _ value: String) -> some View {
    Button {
      edit(step)
    } label: {
      HStack(spacing: Space.md) {
        Image(systemName: symbol).font(.system(size: 16)).foregroundStyle(Palette.muted).frame(width: 24)
        Text(step.title).font(.system(size: 14, weight: .semibold)).foregroundStyle(Palette.text)
        Spacer()
        Text(value).font(.system(size: 13)).foregroundStyle(Palette.muted).lineLimit(1)
        Image(systemName: "chevron.right").font(.system(size: 11, weight: .semibold)).foregroundStyle(Palette.dim)
      }
      .padding(.horizontal, Space.xl)
      .frame(height: 56)
      .contentShape(.rect)
    }
    .buttonStyle(HoverRowStyle(radius: 0))
  }
}

private struct SetupCard<Item: Identifiable, Row: View>: View {
  let items: [Item]
  @ViewBuilder let row: (Item) -> Row

  init(_ items: [Item], @ViewBuilder row: @escaping (Item) -> Row) {
    self.items = items
    self.row = row
  }

  var body: some View {
    VStack(spacing: 0) {
      ForEach(items) { item in
        row(item)
          .padding(.horizontal, Space.xl)
          .padding(.vertical, Space.sm)
          .frame(maxWidth: .infinity, minHeight: 64, alignment: .leading)
          .overlay(alignment: .top) {
            if item.id != items.first?.id { Rectangle().fill(Palette.text.opacity(0.05)).frame(height: 1) }
          }
      }
    }
    .frame(maxWidth: .infinity, minHeight: items.isEmpty ? 160 : nil)
    .boardCard()
  }
}

private struct SetupCheckStyle: ToggleStyle {
  @Environment(\.isEnabled) private var enabled

  func makeBody(configuration: Configuration) -> some View {
    Button {
      configuration.isOn.toggle()
    } label: {
      HStack(spacing: Space.md) {
        RoundedRectangle(cornerRadius: 6)
          .fill(configuration.isOn ? Palette.accent : .clear)
          .strokeBorder(configuration.isOn ? .clear : Palette.text.opacity(0.3), lineWidth: 1.5)
          .frame(width: 20, height: 20)
          .overlay {
            if configuration.isOn {
              Image(systemName: "checkmark").font(.system(size: 11, weight: .bold)).foregroundStyle(Palette.onAccent)
            }
          }
          .opacity(enabled ? 1 : 0.6)

        configuration.label.frame(maxWidth: .infinity, alignment: .leading)
      }
      .contentShape(.rect)
    }
    .buttonStyle(.plain)
    .accessibilityRepresentation { Toggle(isOn: configuration.$isOn) { configuration.label } }
  }
}

private struct SetupLoading<Value>: View {
  let resource: Resource<Value>

  var body: some View {
    if let problem = resource.problem {
      ContentUnavailableView("Couldn't check", systemImage: "exclamationmark.triangle", description: Text(problem))
    } else if resource.value == nil {
      LoadingRing()
    }
  }
}
