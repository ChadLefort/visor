import SwiftUI
import VisorKit

struct SetupReady: View {
  @Environment(AppModel.self) private var app
  let draft: SetupDraft
  let logins: ModelLogins
  let edit: (SetupStep) -> Void

  var body: some View {
    let tools = draft.tools.value?.needed ?? []
    let skills = draft.skills.value?.skills ?? []
    let projects = app.dashboard?.projects ?? []

    VStack(alignment: .leading, spacing: Space.md) {
      VStack(spacing: 0) {
        line(.you, app.owner?.name ?? draft.name)
        line(.appearance, ThemeStore.shared.theme.name)
        line(.models, model ?? "Not signed in yet", ready: model != nil)

        if !tools.isEmpty {
          let ready = tools.filter(\.ready).count

          line(.tools, "\(ready) of \(tools.count) ready", ready: ready == tools.count)
        }

        line(
          .projects, projects.isEmpty ? "None yet; add one any time" : projects.map(\.name).joined(separator: ", "),
          ready: !projects.isEmpty)
        line(.jira, jira)

        if !skills.isEmpty {
          let installed = skills.filter(\.installed).count

          line(.skills, "\(installed) of \(skills.count) installed", ready: installed == skills.count)
        }
      }
      .padding(.vertical, Space.xs)
      .boardCard()

      Text(
        "New tasks start in Manual and pause after each stage. Each task has its own Auto switch, and Settings has the default. Once you're in, start a Jira ticket, a todo or a chat."
      )
      .font(.system(size: 13)).foregroundStyle(Palette.muted).fixedSize(horizontal: false, vertical: true)
    }
    .task { if draft.tools.value == nil { await draft.tools.load(app.client) { try await $0.setupTools() } } }
    .task { if draft.skills.value == nil { await draft.skills.load(app.client) { try await $0.setupSkills() } } }
    .task { await app.catalog.load() }
  }

  private var model: String? {
    if let id = draft.settings.value(.model)?.string, let provider = draft.settings.value(.provider)?.string {
      return app.catalog.option(for: ModelReference(provider: provider, modelId: id))?.name ?? id
    }

    let connected = logins.status.value?.connected.map(\.name) ?? []

    return connected.isEmpty ? nil : connected.formatted(.list(type: .and))
  }

  private var jira: String {
    let board = draft.settings.value(.jiraBoard)

    guard board?["id"]?.number != nil, let name = board?["name"]?.string else { return "Skipped" }

    return draft.settings.value(.jiraEnabled)?.bool == true ? "\(name), starts tickets automatically" : name
  }

  private func line(_ step: SetupStep, _ value: String, ready: Bool = true) -> some View {
    Button {
      edit(step)
    } label: {
      HStack(spacing: Space.md) {
        Image(systemName: ready ? "checkmark.circle" : "exclamationmark.circle").font(.system(size: 16))
          .foregroundStyle(ready ? Palette.green : Palette.yellow)
          .frame(width: 24)
          .accessibilityLabel(ready ? "Ready" : "Needs attention")

        Text(step.title).font(.system(size: 14)).foregroundStyle(Palette.muted).frame(width: 110, alignment: .leading)
        Text(value).font(.system(size: 14.5)).foregroundStyle(Palette.text).lineLimit(1)
        Spacer(minLength: Space.md)
        Image(systemName: "chevron.right").font(.system(size: 11, weight: .semibold)).foregroundStyle(Palette.dim)
      }
      .padding(.horizontal, Space.xl)
      .frame(height: 48)
      .contentShape(.rect)
    }
    .buttonStyle(HoverRowStyle(radius: 0))
  }
}
