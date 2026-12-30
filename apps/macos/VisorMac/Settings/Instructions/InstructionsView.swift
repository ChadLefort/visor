import SwiftUI
import VisorKit

struct InstructionsView: View {
  @Environment(AppModel.self) private var app
  @Environment(SettingsModel.self) private var kept
  @Environment(\.pageColumnSpec) private var column
  @State private var project: String?
  @State private var instructions = Resource<[InstructionsFile]>()
  @State private var subagents = Resource<DefinitionFiles>()
  @State private var councils = Resource<DefinitionFiles>()
  @State private var picked: InstructionsPick? = .instructions
  @State private var naming: DefinitionNaming?
  @State private var removing: DefinitionRemoval?
  @State private var local = false
  @State private var width: CGFloat = 1000

  private var settings: Cached<SettingsSnapshot> { app.queries[SettingsService.snapshot] }

  var body: some View {
    VStack(alignment: .leading, spacing: Space.md) {
      InstructionsScopePicker(project: $project, projects: app.dashboard?.projects ?? [], settings: settings)

      HStack(spacing: 0) {
        list
          .frame(width: width < 700 ? 200 : 268)
          .background(Palette.panelDark)
          .overlay(alignment: .trailing) { Rectangle().fill(Palette.borderSubtle).frame(width: 1) }

        editor.frame(minWidth: 0, maxWidth: .infinity, maxHeight: .infinity)
      }
      .boardCard()
    }
    .frame(minWidth: 0, maxWidth: .infinity)
    .onGeometryChange(for: CGFloat.self, of: \.size.width) { width = $0 }
    .padding(.bottom, Space.pageBottom)
    .pageColumnWidth(column.width, side: column.side)
    .task(id: project) { await load() }
    .task(id: app.client?.server.origin) { local = await Self.onThisMac(app.client?.server.origin) }
    .sheet(item: $naming) { naming in
      DefinitionNameSheet(naming: naming, place: place) { name in try await self.name(naming, name) }
    }
    .confirmationDialog(
      "Delete \(removing?.file.name ?? "")?",
      isPresented: Binding(get: { removing != nil }, set: { if !$0 { removing = nil } }),
      titleVisibility: .visible,
      presenting: removing
    ) { removing in
      Button("Delete \(removing.kind.noun)", role: .destructive) { Task { await remove(removing) } }
    } message: { removing in
      Text(
        removing.file.target.map {
          "The link at \(TildePath.short(removing.file.path)) goes; \(TildePath.short($0)) stays."
        }
          ?? "\(TildePath.short(removing.file.path)) is deleted, and can't be brought back from here.")
    }
  }

  private var place: String {
    project.flatMap { path in app.dashboard?.projects?.first { $0.path == path }?.name } ?? "All projects"
  }

  // MARK: The list

  private var list: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: Space.xxs) {
        sectionHeading("Instructions", first: true)

        Button {
          picked = .instructions
        } label: {
          InstructionsFileRow(
            symbol: "doc.text",
            name: "AGENTS.md",
            detail: project == nil ? "Goes first" : "At the project's root"
          )
          .instructionsRow(chosen: picked == .instructions, unsaved: unsaved(instructions.value?.first?.path))
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(picked == .instructions ? .isSelected : [])

        definitions(.subagent, subagents) {
          if project == nil {
            AgentsDirectoryField(settings: settings) {
              await loadDefinitions(.subagent)
            }
            .padding(.horizontal, Space.xs)
            .padding(.bottom, Space.xs)
          }
        }

        definitions(.council, councils) { EmptyView() }
      }
      .padding(.vertical, Space.sm)
      .padding(.horizontal, Space.xs)
    }
    .scrollEdgeFades()
    .onDeleteCommand {
      guard case .definition(let kind, let id) = picked,
        let file = files(kind).value?.files.first(where: { $0.id == id }),
        file.writable
      else { return }

      removing = DefinitionRemoval(kind: kind, file: file)
    }
  }

  private func sectionHeading(_ title: String, first: Bool = false) -> some View {
    Text(title)
      .font(.desk(.caption, weight: .medium))
      .foregroundStyle(Palette.dim)
      .accessibilityAddTraits(.isHeader)
      .padding(.horizontal, Space.xs)
      .padding(.top, first ? Space.xxs : Space.md)
      .padding(.bottom, Space.xxs)
  }

  @ViewBuilder
  private func definitions<Before: View>(
    _ kind: DefinitionKind, _ files: Resource<DefinitionFiles>, @ViewBuilder before: () -> Before
  ) -> some View {
    let scope = project == nil ? "global" : "project"
    let listed = files.value?.files ?? []
    let own = listed.filter { $0.scope == scope }
    let inherited = listed.filter { $0.scope != scope }

    HStack(spacing: Space.xs) {
      Text(project == nil ? kind.title : "\(kind.title) in \(place)")
        .font(.desk(.caption, weight: .medium))
        .foregroundStyle(Palette.dim)
        .accessibilityAddTraits(.isHeader)

      Spacer(minLength: 0)

      Button {
        naming = DefinitionNaming(kind: kind, intent: .create)
      } label: {
        HStack(spacing: 4) {
          Image(systemName: "plus").font(.system(size: 12, weight: .medium))
          Text("New").font(.desk(.caption, weight: .medium))
        }
        .padding(.horizontal, Space.xs)
        .frame(height: 28)
      }
      .buttonStyle(QuietButtonStyle())
      .hint("New \(kind.noun)")
    }
    .padding(.leading, Space.xs)
    .padding(.top, Space.md)

    before()

    ForEach(own) { file in
      let tag = InstructionsPick.definition(kind, file.id)
      let chosen = picked == tag

      Button {
        picked = tag
      } label: {
        DefinitionRow(kind: kind, file: file)
          .instructionsRow(chosen: chosen, unsaved: unsaved(file.path))
      }
      .buttonStyle(.plain)
      .accessibilityAddTraits(chosen ? .isSelected : [])
      .contextMenu { menu(kind, file) }
    }

    if files.value != nil, own.isEmpty {
      DefinitionEmpty(kind: kind, inProject: project != nil)
    }

    ForEach(files.value?.limits ?? [], id: \.path) { limit in
      Text(limit.problem)
        .font(.desk(.caption))
        .foregroundStyle(Palette.dim)
        .padding(.horizontal, Space.xs)
    }

    if let problem = files.problem {
      Text(problem)
        .font(.desk(.caption))
        .foregroundStyle(Palette.red)
        .padding(.horizontal, Space.xs)
    }

    if !inherited.isEmpty {
      sectionHeading("From all projects")

      ForEach(inherited) { file in
        Button {
          project = nil
          picked = .definition(kind, file.id)
        } label: {
          DefinitionRow(kind: kind, file: file)
            .instructionsRow(chosen: false, unsaved: unsaved(file.path))
        }
        .buttonStyle(.plain)
        .help("Set for every project. Edit it under All projects.")
        .contextMenu {
          Button("Edit under All projects", systemImage: "arrow.up.forward") {
            project = nil
            picked = .definition(kind, file.id)
          }
        }
      }
    }
  }

  @ViewBuilder
  private func menu(_ kind: DefinitionKind, _ file: DefinitionFile) -> some View {
    Button("Rename…", systemImage: "pencil") { naming = DefinitionNaming(kind: kind, intent: .rename(file)) }
      .disabled(!file.writable)
    Button("Duplicate…", systemImage: "plus.square.on.square") {
      naming = DefinitionNaming(kind: kind, intent: .duplicate(file))
    }

    if local {
      Button("Show in Finder", systemImage: "folder") { reveal(file.path) }
    }

    Divider()
    Button("Delete…", systemImage: "trash", role: .destructive) {
      removing = DefinitionRemoval(kind: kind, file: file)
    }
    .disabled(!file.writable)
  }

  // MARK: The editor

  @ViewBuilder
  private var editor: some View {
    switch picked {
    case .instructions:
      if let file = instructions.value?.first {
        InstructionsFileEditor(
          title: "AGENTS.md", path: file.path, target: file.target, about: about(file), placeholder: placeholder,
          text: file.text, writable: file.writable,
          problem: file.state == .unreadable ? "Visor can't read this file." : nil,
          actions: actions(file.target ?? file.path), draft: draft(of: file.path)
        ) { text in
          let saved = try await app.client?.saveInstructions(text, project: project)

          if let saved { instructions.set([saved]) }
        }
        .id(file.path)
      } else {
        status(instructions.problem)
      }
    case .definition(let kind, let id):
      if let file = files(kind).value?.files.first(where: { $0.id == id }) {
        InstructionsFileEditor(
          title: file.name,
          definition: InstructionsDefinition(
            kind: kind, file: file,
            check: { text in
              guard let client = app.client else { throw CancellationError() }

              return try await client.checkDefinition(kind, named: file.name, text: text)
            },
            rename: { naming = DefinitionNaming(kind: kind, intent: .rename(file)) },
            delete: { removing = DefinitionRemoval(kind: kind, file: file) }),
          path: file.path,
          target: file.target,
          about: "",
          placeholder: kind.words.placeholder,
          text: file.text,
          writable: file.writable,
          problem: nil,
          actions: actions(file.target ?? file.path),
          draft: draft(of: file.path)
        ) { text in
          guard let client = app.client else { return }

          _ = try await client.saveDefinition(kind, file, text: text, project: project)
          await load()
        }
        .id(file.id)
      } else {
        ContentUnavailableView("Pick a file", systemImage: "doc.text")
      }
    case nil:
      ContentUnavailableView("Pick a file", systemImage: "doc.text")
    }
  }

  private var placeholder: String {
    project == nil
      ? "How you want agents to work, in every project and chat." : "How agents should work in this repository."
  }

  private func about(_ file: InstructionsFile) -> String {
    if let loaded = file.loaded { return "Missing, so agents read \(loaded) instead until you save this." }

    let missing = file.state == .missing ? " No file yet; saving creates it." : ""

    return project == nil
      ? "More specific instructions win.\(missing)"
      : "Agents in this project read it after the global one. Saving changes your checkout.\(missing)"
  }

  private func actions(_ path: String) -> InstructionsFileActions {
    InstructionsFileActions(reveal: local ? { reveal(path) } : nil, open: opener(path))
  }

  private func opener(_ path: String) -> InstructionsFileActions.Open? {
    if let project, path.hasPrefix(project + "/") {
      let relative = String(path.dropFirst(project.count + 1))

      return InstructionsFileActions.Open(name: ExternalEditor.name) {
        Task {
          await app.attempt("Couldn't open \(relative)") { client in
            try await ExternalEditor.open(client: client, folder: project, path: relative)
          }
        }
      }
    }

    guard local else { return nil }

    return InstructionsFileActions.Open(name: "default app") { NSWorkspace.shared.open(URL(filePath: path)) }
  }

  private func reveal(_ path: String) {
    NSWorkspace.shared.activateFileViewerSelecting([URL(filePath: path)])
  }

  @ViewBuilder
  private func status(_ problem: String?) -> some View {
    if let problem {
      ContentUnavailableView("Couldn't load", systemImage: "exclamationmark.triangle", description: Text(problem))
    } else {
      VStack(alignment: .leading, spacing: Space.sm) {
        Text("AGENTS.md").font(.system(size: 18, weight: .semibold))
        Text(GhostSamples.line(4)).font(.desk(.caption))

        ForEach(0..<10, id: \.self) { line in
          Text(GhostSamples.line(line).prefix(18 + line * 7 % 30)).font(.mono(.body))
        }
      }
      .lineLimit(1)
      .ghost(label: "Loading the file")
      .padding(Space.xl)
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }
  }

  // MARK: Changes

  private func draftKey(_ path: String) -> String { "\(app.client?.server.origin.absoluteString ?? "") \(path)" }

  private func draft(of path: String) -> Binding<String?> {
    let key = draftKey(path)

    return Binding(get: { kept.instructionDrafts[key] }, set: { kept.instructionDrafts[key] = $0 })
  }

  private func unsaved(_ path: String?) -> Bool { path.map { kept.instructionDrafts[draftKey($0)] != nil } ?? false }

  private func files(_ kind: DefinitionKind) -> Resource<DefinitionFiles> {
    kind == .subagent ? subagents : councils
  }

  private func load() async {
    async let loadedSettings: Void = settings.load()
    async let files: Void = instructions.load(app.client) { [project] in try await $0.instructions(project: project) }
    async let agents: Void = loadDefinitions(.subagent)
    async let groups: Void = loadDefinitions(.council)

    _ = await (loadedSettings, files, agents, groups)
  }

  private func loadDefinitions(_ kind: DefinitionKind) async {
    await files(kind).load(app.client) { [project] in
      try await $0.definitions(kind, project: project)
    }
  }

  private func name(_ naming: DefinitionNaming, _ name: String) async throws {
    guard let client = app.client else { return }

    let made: DefinitionFile =
      switch naming.intent {
      case .create: try await client.createDefinition(naming.kind, named: name, project: project)
      case .rename(let file): try await client.renameDefinition(naming.kind, file, to: name, project: project)
      case .duplicate(let file):
        try await client.saveDefinition(
          naming.kind, try await client.createDefinition(naming.kind, named: name, project: project),
          text: file.text, project: project)
      }

    await load()
    picked = .definition(naming.kind, made.id)
  }

  private func remove(_ removal: DefinitionRemoval) async {
    let removed: Void? = await app.attempt("Couldn't delete \(removal.file.name)") { [project] in
      try await $0.removeDefinition(removal.kind, removal.file, project: project)
    }

    if picked == .definition(removal.kind, removal.file.id) { picked = .instructions }

    if removed != nil { kept.instructionDrafts[draftKey(removal.file.path)] = nil }

    await load()
  }

  @concurrent
  private static func onThisMac(_ origin: URL?) async -> Bool {
    origin.map(ExternalEditor.isThisMac) ?? false
  }
}

private struct AgentsDirectoryField: View {
  @Environment(AppModel.self) private var app
  let settings: Cached<SettingsSnapshot>
  let onSaved: () async -> Void
  @State private var text = ""
  @State private var synced = false
  @FocusState private var focused: Bool

  private var saved: String { settings.value?.settings["agentsRoot"]?.string ?? "" }

  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      Text("Agents directory")
        .font(.desk(.caption, weight: .semibold))
        .foregroundStyle(Palette.text)

      TextField("~/.pi/agent/agents", text: $text)
        .labelsHidden()
        .boardField()
        .focused($focused)
        .onSubmit { Task { await commit() } }
        .onChange(of: focused) { _, isFocused in
          if !isFocused { Task { await commit() } }
        }
        .onChange(of: saved, initial: true) { _, next in
          if !focused || !synced {
            text = next
            synced = true
          }
        }
    }
  }

  private func commit() async {
    let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)

    guard !trimmed.isEmpty, trimmed != saved else { return }

    let change = SettingsService.change(["agentsRoot": .string(trimmed)])

    guard await app.attempt("Couldn't update the agents directory", change) != nil else {
      text = saved

      return
    }

    await onSaved()
  }
}

enum InstructionsPick: Hashable {
  case instructions
  case definition(DefinitionKind, String)
}

private struct DefinitionRemoval {
  let kind: DefinitionKind
  let file: DefinitionFile
}

enum TildePath {
  // oxlint-disable-next-line visor/comments -- the server runs under its own user, whose home folder this Mac can't ask for
  static func short(_ path: String) -> String {
    path.replacing(/^\/(Users|home)\/[^\/]+/, with: "~")
  }
}

extension View {
  fileprivate func instructionsRow(chosen: Bool, unsaved: Bool) -> some View {
    frame(maxWidth: .infinity, alignment: .leading)
      .overlay(alignment: .topTrailing) {
        if unsaved {
          Circle().fill(Palette.accent).frame(width: 6, height: 6).padding(Space.xs).accessibilityLabel("Unsaved edits")
        }
      }
      .rowHighlight(chosen: chosen, radius: Space.rowRadius)
  }
}
