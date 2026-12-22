import SwiftUI
import VisorKit

struct JiraSettingsView: View {
  @Environment(AppModel.self) private var app
  let store: SettingsStore

  @State private var pickedBoardId: Int?
  @State private var pickingDefaultBoard = false
  @State private var switchingBoard = false
  @State private var refreshingBoards = false
  @State private var saving = false
  @State private var savedBanner = false
  @State private var refreshFailed: [String]?
  @State private var actionError: String?

  private var connectionRead: Cached<JiraConnection> { app.queries[JiraService.connection] }
  private var boardListRead: Cached<JiraBoardList> { app.queries[JiraService.boardList] }

  var body: some View {
    SettingsList {
      connectionSection

      if let defaultBoard {
        boardSection(defaultBoard: defaultBoard)
        projectKeysSection(defaultBoard: defaultBoard)

        let mapped = mappedBoard(defaultBoard: defaultBoard)

        JiraMappingSection(
          defaultBoard: defaultBoard,
          otherBoards: otherBoards,
          mappedBoard: mapped.board,
          pickedBoardId: $pickedBoardId,
          disabled: saving || switchingBoard || refreshingBoards
        ) { next in
          stageBoard(next, isDefault: mapped.isDefault)
        }
      } else if store.problem == nil {
        GhostSections(label: "Loading Jira settings", rows: [2, 3])
      }
    }
    .pageTitle("Jira")
    .task {
      async let settingsLoad: Void = store.load(app.queries)
      async let connectionLoad: Void = connectionRead.load()
      async let boardListLoad: Void = boardListRead.load()
      _ = await (settingsLoad, connectionLoad, boardListLoad)
    }
    .ringRefreshable {
      async let settingsLoad: Void = store.load(app.queries)
      async let connectionLoad: Void = connectionRead.refresh()
      async let boardListLoad: Void = boardListRead.refresh()
      _ = await (settingsLoad, connectionLoad, boardListLoad)
    }
    .onDisappear { store.discard() }
    .pinnedBar(.bottom, inset: false) {
      if !store.pending.isEmpty {
        VStack(spacing: 6) {
          if let validationProblem {
            Text(validationProblem)
              .font(.footnote)
              .foregroundStyle(Palette.red)
              .padding(.horizontal, 16)
          }

          SaveBar(
            count: store.pending.count,
            canSave: validationProblem == nil && !saving,
            discard: {
              savedBanner = false
              store.discard()
            },
            save: commitSave
          )
        }
      } else if savedBanner {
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
      if let defaultBoard {
        JiraBoardPickerSheet(
          currentId: defaultBoard.id,
          boardList: boardListRead.value,
          problem: boardListRead.problem,
          onRetry: { Task { await boardListRead.refresh() } }
        ) { pickedId in
          pickingDefaultBoard = false
          selectDefaultBoard(pickedId)
        }
      }
    }
  }

  @ViewBuilder
  private var connectionSection: some View {
    Section {
      if let connection = connectionRead.value {
        if let host = connection.host {
          LabeledContent("Site") {
            Text(host).font(.mono(14)).foregroundStyle(Palette.text)
          }
        }

        if let account = connection.account {
          HStack(spacing: 12) {
            PersonPhoto(name: account.name, photo: account.avatar, source: .jira, size: 32)
            VStack(alignment: .leading, spacing: 2) {
              Text(account.name).foregroundStyle(Palette.text)
              if let email = account.email {
                Text(email).font(.footnote).foregroundStyle(Palette.muted)
              }
            }
          }
        }

        HStack(spacing: 8) {
          Circle().fill(connection.connected ? Palette.green : Palette.red).frame(width: 8, height: 8)
          Text(connection.text)
            .foregroundStyle(connection.connected ? Palette.green : Palette.red)
        }

        if let error = connection.error {
          Text(error).font(.footnote).foregroundStyle(Palette.red)
        }
      } else if let problem = connectionRead.problem {
        VStack(alignment: .leading, spacing: 6) {
          Text(problem).font(.footnote).foregroundStyle(Palette.red)
          Button("Try again") { Task { await connectionRead.refresh() } }
        }
      } else {
        GhostRows(label: "Checking Jira connection", count: 2)
      }
    } header: {
      Label("Connection", mark: .jira)
    } footer: {
      Text("Change the site and login in the jira CLI.")
    }
    .listRowBackground(Palette.panel)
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
          if switchingBoard {
            ProgressView().controlSize(.small)
          } else {
            Image(systemName: "chevron.up.chevron.down").font(.caption).foregroundStyle(Palette.dim)
          }
        }
      }
      .disabled(saving || switchingBoard || refreshingBoards)

      Button {
        refreshBoards()
      } label: {
        HStack {
          Label(refreshingBoards ? "Refreshing boards..." : "Refresh boards", systemImage: "arrow.clockwise")
          Spacer()
          if refreshingBoards {
            ProgressView().controlSize(.small)
          } else if let readDate = boardListRead.value?.readDate {
            Text(readDate.formatted(.relative(presentation: .named, unitsStyle: .abbreviated)))
              .font(.footnote)
              .foregroundStyle(Palette.dim)
          }
        }
      }
      .disabled(saving || switchingBoard || refreshingBoards)

      if let actionError {
        Text(actionError).font(.footnote).foregroundStyle(Palette.red)
      }

      if let refreshFailed, !refreshFailed.isEmpty {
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
    let keys = JiraBoard.linkedProjectKeys(in: [defaultBoard] + otherBoards)
    let allProjects = app.dashboard?.projects ?? []
    let workflowChoices = WorkflowName.all(store.saved)

    return Section {
      ForEach(keys, id: \.self) { key in
        JiraKeyProjectRow(
          key: key,
          linked: projectLinks[key] ?? [],
          workflow: keyWorkflows[key] ?? WorkflowDraft.defaultId,
          projects: allProjects,
          workflowChoices: workflowChoices,
          disabled: saving || switchingBoard || refreshingBoards,
          onChangeLinks: { paths in
            var next = projectLinks

            next[key] = paths.isEmpty ? nil : paths
            stageLinks(next)
          },
          onChangeWorkflow: { id in
            var next = keyWorkflows

            next[key] = id == WorkflowDraft.defaultId ? nil : id
            stageWorkflows(next)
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

  private var defaultBoard: JiraBoard? {
    try? store.value(.jiraBoard)?.decode(JiraBoard.self)
  }

  private var otherBoards: [JiraBoard] {
    (try? store.value(.jiraBoards)?.decode([JiraBoard].self)) ?? []
  }

  private var validationProblem: String? {
    guard let defaultBoard else { return nil }

    let boards = [defaultBoard] + otherBoards

    return boards.contains(where: { !$0.hasShownStatus }) ? "Show at least one status on the board." : nil
  }

  private func mappedBoard(defaultBoard: JiraBoard) -> (board: JiraBoard, isDefault: Bool) {
    guard let pickedBoardId, pickedBoardId != defaultBoard.id,
      let matched = otherBoards.first(where: { $0.id == pickedBoardId })
    else { return (defaultBoard, true) }

    return (matched, false)
  }

  private var projectLinks: [String: [String]] {
    (store.value(.jiraProjects)?.object ?? [:]).mapValues { $0.array?.compactMap(\.string) ?? [] }
  }

  private var keyWorkflows: [String: String] {
    (store.value(.jiraWorkflows)?.object ?? [:]).compactMapValues(\.string)
  }

  private func stageLinks(_ next: [String: [String]]) {
    savedBanner = false
    let emptySaved = store.saved[SettingKey.jiraProjects.rawValue]?.object?.isEmpty == true
    let encoded: JSONValue =
      next.isEmpty
      ? (emptySaved ? .object([:]) : .null)
      : .object(next.mapValues { .array($0.map(JSONValue.string)) })

    store.stage(.jiraProjects, encoded)
  }

  private func stageWorkflows(_ next: [String: String]) {
    savedBanner = false
    let emptySaved = store.saved[SettingKey.jiraWorkflows.rawValue]?.object?.isEmpty == true
    let encoded: JSONValue =
      next.isEmpty
      ? (emptySaved ? .object([:]) : .null)
      : .object(next.mapValues(JSONValue.string))

    store.stage(.jiraWorkflows, encoded)
  }

  private func stageBoard(_ board: JiraBoard, isDefault: Bool) {
    savedBanner = false

    if isDefault {
      store.stage(.jiraBoard, board.jsonValue)
    } else {
      let updated = otherBoards.map { $0.id == board.id ? board : $0 }

      store.stage(.jiraBoards, .array(updated.map(\.jsonValue)))
    }
  }

  private func commitSave() async {
    guard !saving, validationProblem == nil, !store.pending.isEmpty else { return }

    saving = true
    savedBanner = false
    defer { saving = false }
    await store.save(app.queries)

    if store.failure == nil, store.pending.isEmpty { savedBanner = true }
  }

  private func selectDefaultBoard(_ id: Int) {
    Task {
      switchingBoard = true
      actionError = nil
      savedBanner = false
      defer { switchingBoard = false }

      do {
        try await app.queries.mutate(JiraService.defaultBoard(id))
        await app.queries[SettingsService.snapshot].refresh()
        if pickedBoardId == id { pickedBoardId = nil }
      } catch {
        actionError = "Couldn't change the default board: \(error.localizedDescription)"
      }
    }
  }

  private func refreshBoards() {
    Task {
      refreshingBoards = true
      refreshFailed = nil
      actionError = nil
      defer { refreshingBoards = false }

      do {
        let listed = try await app.queries.mutate(JiraService.refreshBoards)
        refreshFailed = listed.failed
        await app.queries[SettingsService.snapshot].refresh()
      } catch {
        actionError = "Couldn't refresh the boards: \(error.localizedDescription)"
      }
    }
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
