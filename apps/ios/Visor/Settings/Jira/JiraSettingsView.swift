import SwiftUI
import VisorKit

struct JiraSettingsView: View {
  @Environment(AppModel.self) private var app
  @State private var jira: JiraSettingsModel
  @State private var pickingDefaultBoard = false

  init(store: SettingsStore) { _jira = State(initialValue: JiraSettingsModel(store: store)) }

  private var store: SettingsStore { jira.store }
  private var connectionRead: Cached<JiraConnection> { app.queries[JiraService.connection] }
  private var connected: Bool { connectionRead.value?.connected == true }
  private var boardListRead: Cached<JiraBoardList> { app.queries[JiraService.boardList] }

  var body: some View {
    SettingsList {
      JiraConnectionSections()

      if let defaultBoard = jira.defaultBoard {
        boardSection(defaultBoard: defaultBoard)
        projectKeysSection(defaultBoard: defaultBoard)

        let mapped = jira.mappedBoard(defaultBoard: defaultBoard)

        JiraMappingSection(
          defaultBoard: defaultBoard,
          otherBoards: jira.otherBoards,
          mappedBoard: mapped.board,
          pickedBoardId: $jira.pickedBoardId,
          disabled: jira.busy
        ) { next in
          jira.stageBoard(next, isDefault: mapped.isDefault)
        }
      } else if store.problem == nil {
        GhostSections(
          label: "Loading Jira settings",
          sections: [
            GhostSection("Board", [.value("Default board"), .step]),
            GhostSection("Project keys Visor links", [.text, .text, .text]),
          ])
      }
    }
    .pageTitle("Jira")
    .task {
      async let settingsLoad: Void = store.load(app.queries)
      async let connectionLoad: Void = connectionRead.load()
      async let boardListLoad: Void = app.queries.readJiraBoards { await $0.load() }
      _ = await (settingsLoad, connectionLoad, boardListLoad)
    }
    .ringRefreshable {
      async let settingsLoad: Void = store.load(app.queries)
      async let connectionLoad: Void = connectionRead.refresh()
      async let boardListLoad: Void = app.queries.readJiraBoards { await $0.refresh() }
      _ = await (settingsLoad, connectionLoad, boardListLoad)
    }
    .onDisappear { store.discard() }
    .pinnedBar(.bottom, inset: false) {
      if !store.pending.isEmpty {
        VStack(spacing: 6) {
          if let validationProblem = jira.validationProblem {
            Text(validationProblem)
              .font(.footnote)
              .foregroundStyle(Palette.red)
              .padding(.horizontal, 16)
          }

          SaveBar(
            count: store.pending.count,
            canSave: jira.validationProblem == nil && !jira.saving,
            discard: jira.discard,
            save: { await jira.save(app.queries) }
          )
        }
      } else if jira.savedBanner {
        Text(
          store.restartRequired
            ? "Saved. Restart Visor's backend to apply it."
            : "Saved. No tasks were started or resumed."
        )
        .font(.footnote.weight(.medium))
        .foregroundStyle(Palette.muted)
        .padding(.horizontal, 16)
        .padding(.vertical, 10)
        .controlGlass(in: .capsule, interactive: false)
        .padding(.bottom, 6)
      }
    }
    .sheet(isPresented: $pickingDefaultBoard) {
      if let defaultBoard = jira.defaultBoard {
        JiraBoardPickerSheet(
          currentId: defaultBoard.id,
          boardList: boardListRead.value,
          problem: boardListRead.problem,
          onRetry: { Task { await boardListRead.refresh() } }
        ) { pickedId in
          pickingDefaultBoard = false
          jira.selectDefaultBoard(pickedId, app.queries)
        }
      }
    }
  }

  private func boardSection(defaultBoard: JiraBoard) -> some View {
    Section {
      Button {
        pickingDefaultBoard = true
      } label: {
        HStack {
          VStack(alignment: .leading, spacing: 2) {
            Text("Default board").foregroundStyle(Palette.text)
            Text(defaultBoard.name).font(.footnote).foregroundStyle(Palette.muted)
          }
          Spacer()
          if jira.switchingBoard {
            LoadingRing(size: .small)
          } else {
            Image(systemName: "chevron.up.chevron.down").font(.caption).foregroundStyle(Palette.dim)
          }
        }
      }
      .disabled(jira.busy || !connected)

      Button {
        jira.refreshBoards(app.queries)
      } label: {
        HStack {
          Label(jira.refreshingBoards ? "Refreshing boards..." : "Refresh boards", systemImage: "arrow.clockwise")
          Spacer()
          if jira.refreshingBoards {
            LoadingRing(size: .small)
          } else if let readDate = boardListRead.value?.readDate {
            Text(readDate.formatted(.relative(presentation: .named, unitsStyle: .abbreviated)))
              .font(.footnote)
              .foregroundStyle(Palette.dim)
          }
        }
      }
      .disabled(jira.busy || !connected)

      if let actionError = jira.actionError {
        Text(actionError).font(.footnote).foregroundStyle(Palette.red)
      }

      if let refreshFailed = jira.refreshFailed, !refreshFailed.isEmpty {
        Text("Couldn't refresh: \(refreshFailed.joined(separator: ", ")).")
          .font(.footnote)
          .foregroundStyle(Palette.yellow)
      }
    } header: {
      Text("Board")
    } footer: {
      Text(
        "The board the Jira view opens on a device that hasn't picked one. Its columns set the workflow below."
      )
    }
    .listRowBackground(Palette.panel)
  }

  private func projectKeysSection(defaultBoard: JiraBoard) -> some View {
    let keys = jira.linkedKeys(defaultBoard: defaultBoard)
    let allProjects = app.dashboard?.projects ?? []
    let workflowChoices = WorkflowName.all(store.saved)

    return Section {
      ForEach(keys, id: \.self) { key in
        JiraKeyProjectRow(
          key: key,
          linked: jira.projectLinks[key] ?? [],
          workflow: jira.keyWorkflows[key] ?? WorkflowDraft.defaultId,
          projects: allProjects,
          workflowChoices: workflowChoices,
          disabled: jira.busy,
          onChangeLinks: { paths in
            var next = jira.projectLinks

            next[key] = paths.isEmpty ? nil : paths
            jira.stageLinks(next)
          },
          onChangeWorkflow: { id in
            var next = jira.keyWorkflows

            next[key] = id == WorkflowDraft.defaultId ? nil : id
            jira.stageWorkflows(next)
          }
        )
      }
    } header: {
      Text("Project keys Visor links")
    } footer: {
      Text("A ticket starts in its key's first project and follows its key's workflow.")
    }
    .listRowBackground(Palette.panel)
  }
}

private struct JiraKeyProjectRow: View {
  let key: String
  let linked: [String]
  let workflow: String
  let projects: [Project]
  let workflowChoices: [WorkflowName]
  let disabled: Bool
  let onChangeLinks: @MainActor ([String]) -> Void
  let onChangeWorkflow: @MainActor (String) -> Void

  var body: some View {
    let available = projects.filter { !linked.contains($0.path) }

    VStack(alignment: .leading, spacing: 10) {
      HStack {
        Text(key)
          .font(.mono(13, weight: .semibold))
          .foregroundStyle(Palette.text)
          .padding(.horizontal, 8)
          .padding(.vertical, 3)
          .background(Palette.panelDark, in: .rect(cornerRadius: 6))

        Spacer()

        Menu {
          ForEach(available) { project in
            Button(project.name, systemImage: "folder") {
              onChangeLinks(linked + [project.path])
            }
          }
        } label: {
          Label("Project", systemImage: "plus")
            .font(.subheadline.weight(.medium))
        }
        .disabled(disabled || available.isEmpty)
      }

      if !linked.isEmpty {
        WrappingRow(spacing: 8) {
          ForEach(linked, id: \.self) { path in
            let name =
              projects.first { $0.path == path }?.name ?? (path.split(separator: "/").last.map(String.init) ?? path)

            HStack(spacing: 6) {
              Image(systemName: "folder").font(.caption).foregroundStyle(Palette.muted)
              Text(name).font(.subheadline).foregroundStyle(Palette.text).lineLimit(1)
              Button("Remove \(name)", systemImage: "xmark.circle.fill") {
                onChangeLinks(linked.filter { $0 != path })
              }
              .labelStyle(.iconOnly)
              .font(.footnote)
              .foregroundStyle(Palette.dim)
              .buttonStyle(.borderless)
              .disabled(disabled)
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 5)
            .background(Palette.panelDark, in: .capsule)
          }
        }
      } else {
        Text(
          projects.isEmpty
            ? "Add a project first. Jira tickets start only in a project."
            : "Its tickets don't start until you link a project."
        )
        .font(.footnote)
        .foregroundStyle(Palette.muted)
      }

      Picker(
        "Workflow",
        selection: Binding(
          get: { workflowChoices.contains { $0.id == workflow } ? workflow : WorkflowDraft.defaultId },
          set: onChangeWorkflow
        )
      ) {
        ForEach(workflowChoices) { choice in
          Text(choice.name).tag(choice.id)
        }
      }
      .disabled(disabled)
    }
    .padding(.vertical, 4)
  }
}
