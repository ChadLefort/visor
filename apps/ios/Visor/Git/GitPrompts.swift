import SwiftUI
import VisorKit

extension View {
  /// What a Git screen asks and tells the owner: an action's preview to confirm, an agent working in
  /// the checkout, a failure, the commit message, a new branch's name, the branch to delete, and the
  /// undo toast after an action that moved history.
  /// A screen another pushes over leaves them to the one on top, by `isActive`.
  func gitPrompts(_ git: GitModel, client: VisorClient?, isActive: Bool = true) -> some View {
    modifier(GitPrompts(git: git, client: client, isActive: isActive))
  }
}

private struct GitPrompts: ViewModifier {
  @Bindable var git: GitModel
  let client: VisorClient?
  let isActive: Bool
  @State private var branchName = ""

  private func shown<Value>(_ value: Value?) -> Value? { isActive ? value : nil }

  private func showing(_ flag: ReferenceWritableKeyPath<GitModel, Bool>) -> Binding<Bool> {
    Binding(get: { isActive && git[keyPath: flag] }, set: { git[keyPath: flag] = $0 })
  }

  func body(content: Content) -> some View {
    content
      .sheet(item: Binding(get: { shown(git.pending.flatMap(\.preview)) }, set: { if $0 == nil { git.pending = nil } }))
    {
      GitPreviewSheet(git: git, pending: $0, client: client)
    }
      .alert(
        "Visor is working here",
        isPresented: Binding(get: { shown(git.pending)?.isAgents == true }, set: { if !$0 { git.pending = nil } }),
        presenting: git.pending
      ) { pending in
        Button("Run anyway", role: .destructive) { Task { await git.confirm(pending, override: true, client) } }
        Button("Cancel", role: .cancel) {}
      } message: { _ in
        Text("Git waits until the agent stops, unless you run it now.")
      }
      .alert(
        "Git didn't do that",
        isPresented: Binding(get: { shown(git.failure) != nil }, set: { if !$0 { git.failure = nil } })
      ) {
        Button("OK", role: .cancel) {}
      } message: {
        Text(git.failure ?? "")
      }
      .sheet(isPresented: showing(\.composingCommit)) { GitCommitSheet(git: git, client: client) }
      .alert("New branch", isPresented: showing(\.namingBranch)) {
        TextField("Name", text: $branchName).autocorrectionDisabled().textInputAutocapitalization(.never)
        Button("Create") {
          let name = branchName.trimmingCharacters(in: .whitespaces)

          branchName = ""
          Task { await git.ask(.createBranch(name, at: "HEAD"), client) }
        }
        .disabled(branchName.trimmingCharacters(in: .whitespaces).isEmpty)
        Button("Cancel", role: .cancel) { branchName = "" }
      } message: {
        Text("It starts at this commit.")
      }
      .sheet(isPresented: showing(\.deletingBranch)) { GitBranchPicker(git: git, client: client) }
      .overlay(alignment: .bottom) {
        if let undo = shown(git.undo) {
          GitUndoToast(undo: undo) { Task { await git.undo(client) } }
            .padding(.bottom, 84)
            .transition(.move(edge: .bottom).combined(with: .opacity))
            .task(id: undo) {
              try? await Task.sleep(for: .seconds(8))
              if git.undo == undo { git.undo = nil }
            }
        }
      }
      .animation(.snappy, value: git.undo)
  }
}

extension GitAction {
  /// What the action is called in a sheet's title, like "Rebase onto main".
  var title: String {
    let field = { (name: String) in json[name]?.string ?? "" }

    return switch kind {
    case "pull": "Pull"
    case "push": "Push to \(field("remote"))"
    case "rebase": "Rebase onto \(field("onto"))"
    case "merge": "Merge \(field("branch"))"
    case "discard": "Discard changes"
    case "branch-create": "New branch \(field("name"))"
    case "branch-delete": "Delete \(field("name"))"
    case "continue": "Continue"
    case "abort": "Abort"
    default: kind.capitalized
    }
  }
}

extension GitModel.Pending {
  var preview: Previewed? {
    if case .preview(let preview) = reason { return Previewed(id: id, pending: self, preview: preview) }

    return nil
  }

  var isAgents: Bool {
    if case .agents = reason { return true }

    return false
  }

  struct Previewed: Identifiable {
    let id: UUID
    let pending: GitModel.Pending
    let preview: GitPreview
  }
}

/// What an action would do, in the server's words: what it would lose, the files it would stop on and
/// the actions to take instead, with Confirm unless it's refused.
private struct GitPreviewSheet: View {
  @Environment(\.dismiss) private var dismiss
  let git: GitModel
  let pending: GitModel.Pending.Previewed
  let client: VisorClient?

  var body: some View {
    let preview = pending.preview

    NavigationStack {
      List {
        Section {
          Text(preview.summary).font(.body.weight(.medium)).foregroundStyle(Palette.text)
          if let refused = preview.refused { Label(refused, systemImage: "nosign").foregroundStyle(Palette.red) }
        } footer: {
          Text(preview.undoable ? "You can undo this." : "This can't be undone.")
        }

        if let details = preview.details, !details.isEmpty {
          Section {
            ForEach(details, id: \.self) { Text($0).font(.mono(13)).lineLimit(2) }
          }
        }

        if !preview.lost.isEmpty {
          Section("Throws away") {
            ForEach(preview.lost, id: \.self) { Text($0).font(.mono(13)) }
          }
        }

        if let conflicts = preview.conflicts, !conflicts.isEmpty {
          Section("Stops on conflicts in") {
            ForEach(conflicts, id: \.self) { Text($0).font(.mono(13)) }
          }
        }

        if !preview.alternatives.isEmpty {
          Section("Instead") {
            ForEach(preview.alternatives, id: \.self) { alternative in
              Button(alternative.label) {
                dismiss()
                Task { await git.ask(alternative.action, client) }
              }
            }
          }
        }
      }
      .listScreen()
      .navigationTitle(pending.pending.action.title)
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) { Button("Cancel", role: .cancel) { dismiss() } }
        ToolbarItem(placement: .confirmationAction) {
          Button(preview.lost.isEmpty ? "Run" : "Throw away", role: preview.lost.isEmpty ? nil : .destructive) {
            Task { await git.confirm(pending.pending, client) }
          }
          .disabled(preview.refused != nil)
          .accessibilityIdentifier("git-confirm")
        }
      }
    }
    .presentationDetents([.medium, .large])
  }
}

/// The commit message, and Commit for what's staged.
private struct GitCommitSheet: View {
  @Environment(\.dismiss) private var dismiss
  let git: GitModel
  let client: VisorClient?
  @State private var message = ""
  @FocusState private var typing: Bool

  var body: some View {
    let staged = git.status.value?.staged.count ?? 0

    NavigationStack {
      TextEditor(text: $message)
        .font(.body)
        .scrollContentBackground(.hidden)
        .focused($typing)
        .padding(.horizontal, 12)
        .screenBackground()
        .navigationTitle("Commit")
        .navigationSubtitle("\(staged) staged \(staged == 1 ? "file" : "files")")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
          ToolbarItem(placement: .cancellationAction) { Button("Cancel", role: .cancel) { dismiss() } }
          ToolbarItem(placement: .confirmationAction) {
            Button("Commit") {
              let text = message

              dismiss()
              Task { await git.run(.commit(text), client) }
            }
            .buttonStyle(.glassProminent)
            .disabled(message.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
          }
        }
        .onAppear { typing = true }
    }
    .presentationDetents([.medium, .large])
  }
}

/// The local branches, a page at a time, to pick one to delete.
private struct GitBranchPicker: View {
  @Environment(\.dismiss) private var dismiss
  let git: GitModel
  let client: VisorClient?
  @State private var branches: [GitRef] = []
  @State private var cursor: String?
  @State private var ended = false
  @State private var problem: String?

  var body: some View {
    NavigationStack {
      List {
        ForEach(branches) { branch in
          Button {
            dismiss()
            Task { await git.ask(.deleteBranch(branch.name), client) }
          } label: {
            HStack {
              Text(branch.name).font(.mono(14)).foregroundStyle(Palette.text).lineLimit(1)
              Spacer()
              if let worktree = branch.worktree {
                Text(worktree).font(.caption).foregroundStyle(Palette.dim).lineLimit(1).truncationMode(.head)
              }
            }
          }
          .disabled(branch.current == true || branch.worktree != nil)
          .onAppear { if branch == branches.last { Task { await more() } } }
        }
        .listRowBackground(Palette.panel)
      }
      .listScreen()
      .overlay {
        if let problem {
          ContentUnavailableView(
            "Can't read the branches", systemImage: "exclamationmark.triangle", description: Text(problem))
        }
      }
      .navigationTitle("Delete a branch")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel", role: .cancel) { dismiss() } } }
      .task { await more() }
    }
  }

  private func more() async {
    guard let client, !ended else { return }

    do {
      let page = try await client.gitBranches(git.target, cursor: cursor)

      branches += page.refs
      cursor = page.cursor
      ended = page.cursor == nil
    } catch {
      problem = VisorError.reaching(client.host, failed: error)?.message
    }
  }
}

/// What an action did, with Undo, for a few seconds.
private struct GitUndoToast: View {
  let undo: GitModel.Undone
  let action: () -> Void

  var body: some View {
    HStack(spacing: 12) {
      Text(undo.message).font(.subheadline).foregroundStyle(Palette.text).lineLimit(2)
      if undo.entry != nil {
        Button("Undo", action: action).font(.subheadline.weight(.semibold)).tint(Palette.accent)
      }
    }
    .padding(.horizontal, 16)
    .padding(.vertical, 12)
    .glassEffect(Palette.glass, in: .capsule)
    .padding(.horizontal, 16)
    .accessibilityElement(children: .combine)
    .accessibilityIdentifier("git-undo")
  }
}
