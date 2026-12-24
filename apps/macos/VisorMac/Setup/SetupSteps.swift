import SwiftUI
import VisorKit

enum SetupStep: String, CaseIterable, Identifiable {
  case you, appearance, models, tools, projects, jira, skills, permissions, done

  var id: Self { self }

  static var allCases: [SetupStep] {
    let shared = SetupStepWords.all.compactMap { SetupStep(rawValue: $0.id) }

    return shared.filter { $0 != .done } + [.permissions] + shared.filter { $0 == .done }
  }

  var title: String { words.title }
  var heading: String { words.heading }
  var lead: String { words.lead }
  var skip: String? { SetupStepWords.all.first { $0.id == rawValue }?.skip }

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
  let settings = SettingsStore()
  var linked: LinkedTool?

  func implicitModel(_ logins: ModelLogins) -> ImplicitModel? {
    logins.status.value?.implicitModel(current: settings.value(.provider)?.string)
  }

  private func saveModel(_ logins: ModelLogins, _ app: AppModel) async -> Bool {
    guard let model = implicitModel(logins) else { return true }

    var values: [SettingKey: JSONValue] = [.provider: .string(model.provider), .model: .string(model.model)]

    values[.thinkingLevel] = model.thinkingLevel.map(JSONValue.string)
    await settings.save(app.queries, now: values)
    app.failure = settings.failure ?? app.failure

    return settings.failure == nil
  }

  func save(_ step: SetupStep, logins: ModelLogins, app: AppModel) async -> Bool {
    switch step {
    case .models, .done: return await saveModel(logins, app)
    case .you:
      let typed = name.trimmingCharacters(in: .whitespacesAndNewlines)

      guard !typed.isEmpty, typed != app.owner?.name else { return true }

      return await app.attempt("Couldn't save your name") { _ = try await $0.rename(owner: typed) } != nil
    case .skills:
      let declined = settings.names(.declinedSkills)
      let install = (skills.value?.skills ?? []).filter { !$0.installed && !declined.contains($0.name) }.map(\.name)

      guard !install.isEmpty else { return true }

      return await app.attempt("Couldn't install the skills") { client in
        skills.set(try await client.installSetupSkills(install))
      } != nil
    case .jira:
      guard !settings.pending.isEmpty else { return true }

      await settings.save(app.queries)
      app.failure = settings.failure ?? app.failure

      return settings.failure == nil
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
    case .you: SetupYou(draft: draft)
    case .appearance: SettingsList { ThemeGrid {} }.settingsInline()
    case .models: models
    case .tools: SetupTools(draft: draft)
    case .projects: SetupProjects()
    case .jira: jira
    case .skills: SetupSkills(draft: draft)
    case .permissions: PermissionsList(layout: .tiles)
    case .done: SetupReady(draft: draft, logins: logins, edit: edit)
    }
  }

  private var models: some View {
    VStack(spacing: Space.xl) {
      ModelProvidersView(logins: logins)

      if logins.status.value?.connected.isEmpty == false {
        SettingsList {
          Section("New tasks start on") {
            DefaultModelRows(store: draft.settings, implicit: draft.implicitModel(logins)?.reference)
          }
        }
        .task { await app.catalog.load() }
      }
    }
    .settingsInline()
  }

  private var jira: some View {
    VStack(spacing: Space.xl) {
      JiraSettingsView(store: draft.settings)

      if (try? draft.settings.value(.jiraBoard)?.decode(JiraBoard.self))?.startsWork == true {
        SettingsList {
          Section {
            Toggle(isOn: startsTickets) {
              Text(Sentences.shared.jiraIntake)
              Text("New tickets assigned to you start on their own. Agents start work on them without asking.")
            }
          }
        }
      }
    }
    .settingsInline()
  }

  private var startsTickets: Binding<Bool> {
    Binding(
      get: { draft.settings.value(.jiraEnabled)?.bool ?? false },
      set: { on in Task { await draft.settings.save(app.queries, now: [.jiraEnabled: .bool(on)]) } })
  }
}

private struct SetupProjects: View {
  @Environment(AppModel.self) private var app

  var body: some View {
    SettingsList { ProjectListSection(projects: app.dashboard?.projects ?? []) }.settingsInline()
  }
}

private struct SetupSkills: View {
  @Environment(AppModel.self) private var app
  @Bindable var draft: SetupDraft

  var body: some View {
    VStack(alignment: .leading, spacing: Space.md) {
      if let checks = draft.skills.value {
        Text(
          checks.skills.isEmpty
            ? "This copy of Visor has none to add."
            : "\(checks.skills.filter(\.installed).count) of \(checks.skills.count) installed"
        )
        .font(.system(size: 14, weight: .semibold)).foregroundStyle(Palette.text)
      }

      SetupCard(draft.skills.value?.skills ?? []) { skill in
        Toggle(isOn: chosen(skill)) {
          VStack(alignment: .leading, spacing: 3) {
            Text(skill.name).font(.mono(14, weight: .semibold)).foregroundStyle(Palette.text)
            Text(skill.error ?? Capabilities.summary(skill.description)).font(.system(size: 12.5))
              .foregroundStyle(skill.error == nil ? Palette.muted : Palette.red).lineLimit(2)
          }
        }
        .toggleStyle(BoardCheckStyle())
        .disabled(skill.installed)
      }
      .overlay { SetupLoading(resource: draft.skills) }

      if let folder = draft.skills.value?.folder {
        Text(
          "Continue installs the checked skills into \(TildePath.short(folder)). A skill you already have stays as it is."
        )
        .font(.system(size: 12.5)).foregroundStyle(Palette.dim)
      }
    }
    .task { await draft.skills.load(app.client) { try await $0.setupSkills() } }
  }

  private func chosen(_ skill: SkillCheck) -> Binding<Bool> {
    Binding {
      skill.installed || !draft.settings.names(.declinedSkills).contains(skill.name)
    } set: { on in
      Task { await draft.settings.save(app.queries, skill.name, in: .declinedSkills, included: !on) }
    }
  }
}

struct SetupCard<Item: Identifiable, Row: View>: View {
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

struct SetupLoading<Value>: View {
  let resource: Resource<Value>

  var body: some View {
    if let problem = resource.problem {
      ContentUnavailableView("Couldn't check", systemImage: "exclamationmark.triangle", description: Text(problem))
    } else if resource.value == nil {
      LoadingRing()
    }
  }
}
