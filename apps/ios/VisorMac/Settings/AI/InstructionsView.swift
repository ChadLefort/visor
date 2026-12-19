import SwiftUI
import VisorKit

struct InstructionsView: View {
  private enum Picked: Hashable {
    case instructions
    case definition(DefinitionKind, String)
  }

  @Environment(AppModel.self) private var app
  @State private var project: String?
  @State private var instructions = Resource<[InstructionsFile]>()
  @State private var subagents = Resource<[DefinitionFile]>()
  @State private var councils = Resource<[DefinitionFile]>()
  @State private var picked: Picked? = .instructions
  @State private var naming: Naming?
  @State private var removing: (kind: DefinitionKind, file: DefinitionFile)?

  var body: some View {
    HStack(spacing: 0) {
      list
        .frame(width: 280)
        .overlay(alignment: .trailing) { Rectangle().fill(Palette.borderSubtle).frame(width: 1) }

      editor.frame(maxWidth: .infinity, maxHeight: .infinity)
    }
    .boardCard()
    .padding(.top, Space.pageTop)
    .padding(.bottom, Space.pageBottom)
    .task(id: project) { await load() }
    .alert(naming?.title ?? "", isPresented: Binding(get: { naming != nil }, set: { if !$0 { naming = nil } })) {
      TextField("Name", text: Binding(get: { naming?.name ?? "" }, set: { naming?.name = $0 }))
      Button(naming?.action ?? "Save") { Task { await name() } }
      Button("Cancel", role: .cancel) {}
    } message: {
      Text(naming?.note ?? "")
    }
    .confirmationDialog(
      "Remove \(removing?.file.name ?? "")?",
      isPresented: Binding(get: { removing != nil }, set: { if !$0 { removing = nil } }),
      presenting: removing
    ) { removing in
      Button("Remove", role: .destructive) { Task { await remove(removing.kind, removing.file) } }
    } message: { _ in
      Text("This deletes its file.")
    }
  }

  // MARK: The list

  private var list: some View {
    VStack(alignment: .leading, spacing: 0) {
      BoardPicker(
        title: "Project", selection: $project,
        choices: [(String?.none, "All projects")] + (app.dashboard?.projects ?? []).map { (Optional($0.path), $0.name) }
      )
      .help("Whose instructions, subagents and councils to show")
      .padding(.horizontal, Space.md)
      .padding(.top, Space.md)
      .padding(.bottom, Space.xs)

      files
    }
  }

  private var files: some View {
    List(selection: $picked) {
      Section("Instructions") {
        Label("AGENTS.md", systemImage: "doc.text").tag(Picked.instructions)
      }

      definitions(.subagent, "Subagents", subagents)
      definitions(.council, "Councils", councils)
    }
    .listStyle(.sidebar)
    .scrollContentBackground(.hidden)
  }

  private func definitions(_ kind: DefinitionKind, _ title: String, _ files: Resource<[DefinitionFile]>) -> some View {
    Section {
      ForEach(files.value ?? []) { file in
        HStack(spacing: Space.xs) {
          Label(file.name, systemImage: kind == .subagent ? "person.crop.circle" : "person.3")
            .foregroundStyle(file.off || file.replaced == true ? Palette.muted : Palette.text)

          Spacer(minLength: 0)

          if file.error != nil {
            Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(Palette.yellow).help(file.error ?? "")
          } else if file.off {
            Text("Off").font(.system(size: 11)).foregroundStyle(Palette.muted)
          }
        }
        .tag(Picked.definition(kind, file.id))
        .contextMenu {
          Button("Rename…", systemImage: "pencil") { naming = Naming(kind: kind, renaming: file) }
            .disabled(!file.writable)
          Button("Show in Finder", systemImage: "folder") {
            NSWorkspace.shared.activateFileViewerSelecting([URL(filePath: file.path)])
          }
          Divider()
          Button("Remove…", systemImage: "trash", role: .destructive) { removing = (kind, file) }
            .disabled(!file.writable)
        }
      }

      if let problem = files.problem { Text(problem).font(.system(size: 12)).foregroundStyle(Palette.red) }
    } header: {
      HStack {
        Text(title)
        Spacer()
        Button("New \(kind.rawValue.capitalized)", systemImage: "plus") { naming = Naming(kind: kind) }
          .labelStyle(.iconOnly)
          .buttonStyle(.borderless)
          .help("New \(kind.rawValue)")
      }
    }
  }

  // MARK: The editor

  @ViewBuilder
  private var editor: some View {
    switch picked {
    case .instructions:
      if let file = instructions.value?.first {
        FileEditor(
          title: "AGENTS.md", path: file.target ?? file.path, text: file.text, writable: file.writable,
          note: note(file), problem: file.state == .unreadable ? "Visor can't read this file." : nil
        ) { text in
          let saved = try await app.client?.saveInstructions(text, project: project)

          if let saved { instructions.set([saved]) }
        }
        .id(file.path)
      } else {
        status(instructions.problem)
      }
    case .definition(let kind, let id):
      if let file = (kind == .subagent ? subagents : councils).value?.first(where: { $0.id == id }) {
        FileEditor(
          title: file.name, path: file.target ?? file.path, text: file.text, writable: file.writable,
          note: file.look?.description ?? (file.replaced == true ? "Another definition with this name wins." : nil),
          problem: file.error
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

  private func note(_ file: InstructionsFile) -> String {
    if let loaded = file.loaded { return "Missing, so agents read \(loaded) instead until you save this." }

    return project == nil
      ? "Every agent reads these, in every project, before the project's own AGENTS.md."
      : "Agents working in this project read these after the global ones."
  }

  @ViewBuilder
  private func status(_ problem: String?) -> some View {
    if let problem {
      ContentUnavailableView("Couldn't load", systemImage: "exclamationmark.triangle", description: Text(problem))
    } else {
      VStack(alignment: .leading, spacing: Space.sm) {
        Text("AGENTS.md").font(.system(size: 15, weight: .semibold))
        Text(GhostSamples.line(4)).font(.system(size: 12))

        ForEach(0..<10, id: \.self) { line in
          Text(GhostSamples.line(line).prefix(18 + line * 7 % 30)).font(.mono(12.5))
        }
      }
      .lineLimit(1)
      .ghost(label: "Loading the file")
      .padding(Space.lg)
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }
  }

  // MARK: Changes

  private func load() async {
    async let files: Void = instructions.load(app.client) { [project] in try await $0.instructions(project: project) }
    async let agents: Void = subagents.load(app.client) { [project] in
      try await $0.definitions(.subagent, project: project)
    }
    async let groups: Void = councils.load(app.client) { [project] in
      try await $0.definitions(.council, project: project)
    }

    _ = await (files, agents, groups)
  }

  private func name() async {
    guard let naming, let client = app.client else { return }

    let name = naming.name.trimmingCharacters(in: .whitespaces)

    guard !name.isEmpty else { return }

    let made = await app.attempt("Couldn't \(naming.action.lowercased()) \(name)") { _ in
      if let file = naming.renaming {
        try await client.renameDefinition(naming.kind, file, to: name, project: project)
      } else {
        try await client.createDefinition(naming.kind, named: name, project: project)
      }
    }

    await load()

    if let made { picked = .definition(naming.kind, made.id) }
  }

  private func remove(_ kind: DefinitionKind, _ file: DefinitionFile) async {
    await app.attempt("Couldn't remove \(file.name)") { [project] in
      try await $0.removeDefinition(kind, file, project: project)
    }

    if picked == .definition(kind, file.id) { picked = .instructions }

    await load()
  }
}

private struct Naming {
  let kind: DefinitionKind
  var renaming: DefinitionFile?
  var name = ""

  init(kind: DefinitionKind, renaming: DefinitionFile? = nil) {
    self.kind = kind
    self.renaming = renaming
    name = renaming?.name ?? ""
  }

  var title: String { renaming == nil ? "New \(kind.rawValue)" : "Rename \(renaming?.name ?? "")" }
  var action: String { renaming == nil ? "Create" : "Rename" }
  var note: String {
    kind == .subagent
      ? "Conversations mention it by this name." : "Conversations mention it as @council: and this name."
  }
}

private struct FileEditor: View {
  let title: String
  let path: String
  let text: String
  let writable: Bool
  let note: String?
  let problem: String?
  let save: (String) async throws -> Void

  @State private var draft: String?
  @State private var saving = false
  @State private var failure: String?

  var body: some View {
    VStack(alignment: .leading, spacing: Space.md) {
      HStack(alignment: .firstTextBaseline, spacing: Space.md) {
        VStack(alignment: .leading, spacing: Space.xxs) {
          Text(title).font(.system(size: 17, weight: .semibold))
          Text(path).font(.mono(11.5)).foregroundStyle(Palette.muted).textSelection(.enabled).lineLimit(1)
            .truncationMode(.middle)
        }

        Spacer(minLength: Space.md)

        if draft != nil {
          Button("Revert") { draft = nil }.buttonStyle(BoardButtonStyle())
          Button(saving ? "Saving…" : "Save") { Task { await commit() } }
            .buttonStyle(BoardButtonStyle(prominent: true))
            .keyboardShortcut("s", modifiers: .command)
            .disabled(saving)
        }
      }
      .controlSize(.large)

      if let note { Text(note).font(.system(size: 12)).foregroundStyle(Palette.muted) }

      if let shown = failure ?? problem {
        Label(shown, systemImage: "exclamationmark.triangle").font(.system(size: 12)).foregroundStyle(Palette.red)
      }

      if !writable {
        Label("Visor can't write this file.", systemImage: "lock").font(.system(size: 12)).foregroundStyle(
          Palette.muted)
      }

      TextEditor(text: Binding(get: { draft ?? text }, set: { draft = $0 == text ? nil : $0 }))
        .font(.mono(12.5))
        .scrollContentBackground(.hidden)
        .padding(Space.sm)
        .frame(minHeight: 320, idealHeight: 480, maxHeight: .infinity)
        .deskPanel(Palette.bg, radius: Space.rowRadius)
        .disabled(!writable)
    }
    .padding(Space.xl)
  }

  private func commit() async {
    guard let draft else { return }

    saving = true
    failure = nil

    defer { saving = false }

    do {
      try await save(draft)
      self.draft = nil
    } catch {
      failure = error.localizedDescription
    }
  }
}
