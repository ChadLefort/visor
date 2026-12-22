import SwiftUI
import UniformTypeIdentifiers
import VisorKit

struct WorkflowStagesEditor: View {
  @Environment(AppModel.self) private var app
  @Environment(\.pageColumnSpec) private var column
  let store: SettingsStore

  @State private var draft: WorkflowDraft?
  @State private var saved: WorkflowDraft?
  @State private var workflow = WorkflowDraft.defaultId
  @State private var picks: [String: String] = [:]
  @State private var councils = Resource<[CouncilFile]>()
  @State private var saving = false
  @State private var problem: String?
  @State private var importing = false
  @State private var exporting = false
  @State private var renaming = false
  @State private var name = ""
  @State private var removing = false

  var body: some View {
    Group {
      if let draft {
        page(draft)
      } else if let problem = store.problem {
        ContentUnavailableView(
          "Couldn't load the workflow", systemImage: "exclamationmark.triangle", description: Text(problem))
      } else {
        ghost
      }
    }
    .task { await councils.load(app.client) { try await $0.allCouncils() } }
    .onChange(of: store.snapshot?.revision, initial: true) { start() }
  }

  private func page(_ draft: WorkflowDraft) -> some View {
    let stages = draft.stages(workflow)
    let picked = picks[workflow].flatMap { id in stages.first { $0.id == id } } ?? stages.firstRunning

    return ScrollView {
      VStack(alignment: .leading, spacing: Space.sectionGap) {
        header(draft)

        StageCanvas(stages: stages, picked: picked?.id, pick: pick, change: setStages)

        if let picked {
          StageInspector(
            stages: stages, stage: picked, councils: councils.value, pick: pick, change: setStages
          )
          .id(picked.id)
        }

        rules(draft)
      }
      .padding(.top, Space.pageTop)
      .padding(.bottom, Space.pageBottom)
      .pageColumnWidth(column.width, side: column.side)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .scrollContentBackground(.hidden)
    .edgeFades()
    .safeAreaInset(edge: .bottom, spacing: 0) {
      if draft != saved || problem != nil { saveBar.pageColumnWidth(column.width, side: column.side) }
    }
    .fileImporter(isPresented: $importing, allowedContentTypes: [.json]) { read($0) }
    .fileExporter(
      isPresented: $exporting, document: WorkflowFile(data: draft.file(workflow)), contentType: .json,
      defaultFilename: "visor-workflow.json"
    ) { _ in }
    .alert("Rename workflow", isPresented: $renaming) {
      TextField("Name", text: $name)
      Button("Rename") { self.draft?.renaming(workflow, to: name.trimmingCharacters(in: .whitespaces)) }
      Button("Cancel", role: .cancel) {}
    }
    .confirmationDialog(removeTitle(draft), isPresented: $removing) {
      Button("Remove", role: .destructive) {
        self.draft?.removing(workflow)
        workflow = WorkflowDraft.defaultId
      }
    } message: {
      Text("Jira keys that follow it go back to the default once you save.")
    }
  }

  private var ghost: some View {
    VStack(alignment: .leading, spacing: Space.sectionGap) {
      Text("Default workflow").font(.system(size: 13)).frame(width: 280, alignment: .leading).ghost(0)

      StageCanvasGhost()
    }
    .padding(.top, Space.pageTop)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
  }

  private func header(_ draft: WorkflowDraft) -> some View {
    let named = workflow != WorkflowDraft.defaultId

    return VStack(alignment: .leading, spacing: Space.sm) {
      HStack(spacing: Space.sm) {
        BoardPicker(title: "Workflow", selection: $workflow, choices: draft.choices.map { ($0.id, $0.name) })
          .vimTabs($workflow, among: draft.choices.map(\.id))

        Menu {
          Button("New Workflow", systemImage: "plus") { workflow = self.draft?.adding() ?? workflow }
          Button("Duplicate", systemImage: "plus.square.on.square") {
            workflow = self.draft?.duplicating(workflow) ?? workflow
          }

          if named {
            Button("Rename…", systemImage: "pencil") {
              name = draft.choices.first { $0.id == workflow }?.name ?? ""
              renaming = true
            }

            Divider()

            Button("Remove…", systemImage: "trash", role: .destructive) { removing = true }
          }
        } label: {
          Label("Workflows", systemImage: "ellipsis")
        }
        .menuIndicator(.hidden)
        .fixedSize()
        .help("Add, copy, rename or remove workflows")

        Spacer(minLength: Space.md)

        Button("Import…", systemImage: "square.and.arrow.down") { importing = true }
          .help("Fill this workflow from a workflow file")
        Button("Export…", systemImage: "square.and.arrow.up") { exporting = true }
          .help("Save this workflow as a file")

        if let shipped = shipped {
          Button("Use the Shipped \(shipped.name)", systemImage: "arrow.counterclockwise") {
            setStages(shipped.stages)
          }
        }
      }
      .buttonStyle(BoardButtonStyle())
      .controlSize(.large)

      Text(
        "Changes reach only work that hasn't finished its first stage. Drag a stage to move it; drag from its right edge to the stage that comes next, or from its top to one it can go back to."
      )
      .font(.system(size: 12))
      .foregroundStyle(Palette.muted)
      .fixedSize(horizontal: false, vertical: true)
    }
  }

  private func rules(_ draft: WorkflowDraft) -> some View {
    VStack(alignment: .leading, spacing: Space.lg) {
      SettingsCardTitle(title: "Pull requests and Jira", detail: "These apply to every workflow.")

      Toggle(isOn: binding(\.config.pullRequests.draft, in: draft)) {
        Text("Open pull requests as drafts")
        Text("You mark them ready for review.")
      }
      .toggleStyle(SettingsRowSwitch())

      StatusList(
        title: "Statuses tickets can move to", empty: "Any status",
        statuses: binding(\.config.jira.moveTo, in: draft))
    }
    .padding(Space.xl)
    .frame(maxWidth: .infinity, alignment: .leading)
    .deskPanel()
  }

  private var saveBar: some View {
    HStack(spacing: Space.md) {
      VStack(alignment: .leading, spacing: 2) {
        Text(saving ? "Saving…" : "Unsaved changes").font(.system(size: 13, weight: .semibold))

        if let problem {
          Text(problem).font(.system(size: 12)).foregroundStyle(Palette.red).lineLimit(3)
        }
      }

      Spacer(minLength: Space.md)

      Button("Discard") { start(over: true) }
        .disabled(saving)

      Button("Save Workflow") { Task { await save() } }
        .buttonStyle(BoardButtonStyle(prominent: true))
        .keyboardShortcut("s", modifiers: .command)
        .disabled(saving || draft == saved)
    }
    .controlSize(.large)
    .padding(.horizontal, Space.xl)
    .padding(.vertical, Space.sm)
    .controlGlass(in: .capsule, interactive: false)
    .padding(.horizontal, Space.pageMargin)
    .padding(.bottom, Space.md)
  }

  private var shipped: NamedWorkflow? {
    WorkflowDraft.shipped.first { $0.id == workflow }
  }

  private func removeTitle(_ draft: WorkflowDraft) -> String {
    "Remove \(draft.choices.first { $0.id == workflow }?.name ?? "workflow")?"
  }

  private func binding<Value>(_ path: WritableKeyPath<WorkflowDraft, Value>, in shown: WorkflowDraft) -> Binding<Value>
  {
    Binding(
      get: { draft?[keyPath: path] ?? shown[keyPath: path] },
      set: { draft?[keyPath: path] = $0 }
    )
  }

  private func pick(_ id: String) { picks[workflow] = id }

  private func setStages(_ stages: [WorkflowStage]) {
    draft?.setStages(stages, of: workflow)
    problem = nil
  }

  private func start(over: Bool = false) {
    guard let settings = store.snapshot?.settings else { return }

    let read = WorkflowDraft(settings)

    if over || draft == nil || draft == saved { draft = read }

    saved = read
    problem = nil

    if draft?.choices.contains(where: { $0.id == workflow }) != true { workflow = WorkflowDraft.defaultId }
  }

  private func read(_ result: Result<URL, any Error>) {
    do {
      let url = try result.get()
      let scoped = url.startAccessingSecurityScopedResource()

      defer { if scoped { url.stopAccessingSecurityScopedResource() } }

      try draft?.fill(workflow, from: Data(contentsOf: url))
      problem = nil
    } catch {
      problem = error.localizedDescription
    }
  }

  private func save() async {
    guard let draft, let saved, let snapshot = store.snapshot else { return }

    saving = true
    problem = nil

    defer { saving = false }

    do {
      _ = try await app.queries.mutate(
        SettingsService.save(
          SettingsUpdate(settings: draft.saving(into: snapshot.settings, from: saved), revision: snapshot.revision)))
      start(over: true)
    } catch {
      problem = error.localizedDescription
    }
  }
}

private struct WorkflowFile: FileDocument {
  static let readableContentTypes: [UTType] = [.json]

  let data: Data

  init(data: Data) { self.data = data }

  init(configuration: ReadConfiguration) throws {
    data = configuration.file.regularFileContents ?? Data()
  }

  func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper {
    FileWrapper(regularFileWithContents: data)
  }
}

private struct StatusList: View {
  let title: String
  let empty: String
  @Binding var statuses: [String]
  @State private var typed = ""

  var body: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      Text(title).font(.system(size: 13))

      WrappingRow(spacing: Space.xs) {
        if statuses.isEmpty {
          Text(empty).font(.system(size: 12)).foregroundStyle(Palette.muted).padding(.vertical, 5)
        }

        ForEach(statuses, id: \.self) { status in
          Button {
            statuses.removeAll { $0 == status }
          } label: {
            Label(status, systemImage: "xmark").labelStyle(TrailingIcon()).font(.system(size: 13))
              .boardChip()
          }
          .buttonStyle(.plain)
          .help("Remove \(status)")
        }

        TextField("Add a status", text: $typed)
          .boardField()
          .frame(width: 160)
          .onSubmit {
            let status = typed.trimmingCharacters(in: .whitespaces)

            if !status.isEmpty, !statuses.contains(status) { statuses.append(status) }

            typed = ""
          }
      }
    }
  }
}

private struct TrailingIcon: LabelStyle {
  func makeBody(configuration: Configuration) -> some View {
    HStack(spacing: Space.xxs) {
      configuration.title
      configuration.icon.imageScale(.small).foregroundStyle(Palette.muted)
    }
  }
}
