import SwiftUI
import VisorKit

/// What a conversation changed in its worktree, as the web's diff shows it: the working tree, the
/// branch's commits, or everything against its base. Each file opens to its hunks; a line's menu
/// asks Visor about it.
struct ChangesView: View {
  @Environment(ConversationModel.self) private var model
  @State private var scope = "working"
  @State private var diff: WorkspaceDiff?
  @State private var files: [PatchFile] = []
  @State private var failure: String?

  private static let scopes = [("working", "Working"), ("branch", "Branch"), ("base", "Base")]

  var body: some View {
    List {
      Section {
        Picker("Compare", selection: $scope) {
          ForEach(Self.scopes, id: \.0) { Text($0.1).tag($0.0) }
        }
        .pickerStyle(.segmented)
        .listRowBackground(Color.clear)
        .listRowInsets(EdgeInsets())
      } footer: {
        if let diff, diff.available {
          Text(summary(diff)).font(.mono(12))
        }
      }

      if diff == nil, failure == nil {
        Section { GhostRows(label: "Loading the changes", count: 4) }
      }

      if let diff, !diff.available {
        Section {
          Label(diff.reason ?? "There's no diff for this.", systemImage: "info.circle").foregroundStyle(Palette.muted)
        }
        .listRowBackground(Palette.panel)
      } else if let diff, files.isEmpty, (diff.untracked ?? []).isEmpty {
        Section {
          Label("No changes", systemImage: "checkmark.circle").foregroundStyle(Palette.muted)
        }
        .listRowBackground(Palette.panel)
      }

      if !files.isEmpty {
        Section("\(files.count) \(files.count == 1 ? "file" : "files")") {
          ForEach(files) { file in
            NavigationLink {
              FileChangesView(file: file).environment(model)
            } label: {
              ChangedFileRow(file: file)
            }
          }
        }
        .listRowBackground(Palette.panel)
      }

      if let untracked = diff?.untracked, !untracked.isEmpty {
        Section("Not tracked yet") {
          ForEach(untracked, id: \.self) { path in
            HStack(spacing: 10) {
              FileTypeIcon(path: path).frame(width: 22)
              Text(path).font(.mono(13)).foregroundStyle(Palette.text).lineLimit(1).truncationMode(.head)
            }
          }
        }
        .listRowBackground(Palette.panel)
      }

      if let failure {
        Section { Text(failure).foregroundStyle(Palette.red) }.listRowBackground(Palette.panel)
      }
    }
    .scrollContentBackground(.hidden)
    .screenBackground()
    .navigationTitle("Changes")
    .navigationBarTitleDisplayMode(.inline)
    .task(id: scope) { await load() }
    .refreshable { await load() }
  }

  private func load() async {
    guard let client = model.client else { return }

    do {
      let read = try await client.get(AppModel.path(model.key, "diff") + "?scope=\(scope)", as: WorkspaceDiff.self)

      diff = read
      files = PatchFile.parse(read.patch ?? "")
      failure = nil
    } catch {
      failure = error.localizedDescription
    }
  }

  private func summary(_ diff: WorkspaceDiff) -> String {
    let added = files.reduce(0) { $0 + $1.added }
    let removed = files.reduce(0) { $0 + $1.removed }
    let against = scope == "base" ? diff.baseBranch ?? diff.base : diff.base

    return [diff.branch, against.map { "against \($0.prefix(12))" }, "+\(added) -\(removed)"].compactMap { $0 }
      .joined(separator: " · ")
  }
}

/// A changed file: its icon, its name over its folder, and how many lines came and went.
private struct ChangedFileRow: View {
  let file: PatchFile

  var body: some View {
    let name = (file.path as NSString).lastPathComponent
    let folder = (file.path as NSString).deletingLastPathComponent

    HStack(spacing: 10) {
      FileTypeIcon(path: name).frame(width: 22)

      VStack(alignment: .leading, spacing: 1) {
        Text(name).font(.mono(14, weight: .medium)).foregroundStyle(Palette.text).lineLimit(1)

        if !folder.isEmpty || file.oldPath != nil {
          Text(file.oldPath.map { "from \($0)" } ?? folder).font(.caption).foregroundStyle(Palette.dim).lineLimit(1)
            .truncationMode(.head)
        }
      }

      Spacer(minLength: 6)

      Text(letter).font(.mono(12, weight: .bold)).foregroundStyle(tint)

      if file.binary {
        Text("binary").font(.caption).foregroundStyle(Palette.dim)
      } else {
        Text("+\(file.added)").font(.mono(12)).foregroundStyle(Palette.green)
        Text("-\(file.removed)").font(.mono(12)).foregroundStyle(Palette.red)
      }
    }
  }

  private var letter: String {
    switch file.change {
    case .added: "A"
    case .deleted: "D"
    case .renamed: "R"
    case .modified: "M"
    }
  }

  private var tint: Color {
    switch file.change {
    case .added: Palette.green
    case .deleted: Palette.red
    case .renamed: Palette.blue
    case .modified: Palette.yellow
    }
  }
}

/// One file's hunks with both sides' line numbers; long lines scroll sideways together.
struct FileChangesView: View {
  @Environment(ConversationModel.self) private var model
  @Environment(\.dismiss) private var dismiss
  let file: PatchFile
  @State private var asking: PatchFile.Line?
  @State private var question = ""

  var body: some View {
    ScrollView([.vertical, .horizontal]) {
      LazyVStack(alignment: .leading, spacing: 0) {
        if file.binary {
          Text("A binary file; there's nothing to show line by line.").foregroundStyle(Palette.muted).padding(16)
        }

        ForEach(Array(file.hunks.enumerated()), id: \.offset) { _, hunk in
          Text(hunk.header)
            .font(.mono(12))
            .foregroundStyle(Palette.cyan)
            .padding(.horizontal, 12)
            .padding(.vertical, 6)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Palette.cyan.opacity(0.08))

          ForEach(Array(hunk.lines.enumerated()), id: \.offset) { _, line in
            row(line)
          }
        }
      }
      .padding(.bottom, 24)
    }
    .screenBackground()
    .navigationTitle((file.path as NSString).lastPathComponent)
    .navigationBarTitleDisplayMode(.inline)
    .sheet(item: Binding(get: { asking.map(Asked.init) }, set: { asking = $0?.line })) { asked in
      NavigationStack {
        Form {
          Section {
            Text(asked.line.text).font(.mono(13)).foregroundStyle(Palette.text)
          } header: {
            Text("\(file.path):\(asked.line.new ?? asked.line.old ?? 0)")
          }
          TextField("What should Visor know or do?", text: $question, axis: .vertical)
        }
        .navigationTitle("Ask about this line")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
          ToolbarItem(placement: .cancellationAction) { Button("Cancel") { asking = nil } }
          ToolbarItem(placement: .confirmationAction) {
            Button("Send") {
              let at = "\(file.path):\(asked.line.new ?? asked.line.old ?? 0)"

              model.send("About `\(at)`:\n\n> \(asked.line.text)\n\n\(question)")
              question = ""
              asking = nil
            }
            .disabled(question.trimmingCharacters(in: .whitespaces).isEmpty)
          }
        }
      }
      .presentationDetents([.medium])
    }
  }

  private struct Asked: Identifiable {
    let line: PatchFile.Line

    var id: String { "\(line.old ?? -1):\(line.new ?? -1):\(line.text)" }
  }

  private func row(_ line: PatchFile.Line) -> some View {
    HStack(spacing: 0) {
      Text(line.old.map(String.init) ?? "").frame(width: 40, alignment: .trailing)
      Text(line.new.map(String.init) ?? "").frame(width: 40, alignment: .trailing)
      Text(line.kind == .added ? " + " : line.kind == .removed ? " - " : "   ")
      Text(line.text.isEmpty ? " " : line.text)
        .foregroundStyle(line.kind == .note ? Palette.dim : Palette.text)
        .fixedSize()
        .padding(.trailing, 16)
    }
    .font(.mono(12))
    .foregroundStyle(Palette.dim)
    .padding(.vertical, 1)
    .frame(minWidth: UIScreen.main.bounds.width, alignment: .leading)
    .background(
      line.kind == .added ? Palette.green.opacity(0.12) : line.kind == .removed ? Palette.red.opacity(0.12) : .clear
    )
    .contentShape(.rect)
    .contextMenu {
      if line.kind != .note {
        Button("Ask Visor about this line", systemImage: "bubble.left") { asking = line }
        Button("Copy line", systemImage: "doc.on.doc") { UIPasteboard.general.string = line.text }
      }
    }
  }
}
