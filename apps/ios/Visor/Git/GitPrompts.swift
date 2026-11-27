import SwiftUI
import VisorKit

extension View {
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
    Binding(
      get: { isActive && git[keyPath: flag] },
      set: { if isActive { git[keyPath: flag] = $0 } })
  }

  func body(content: Content) -> some View {
    content
      .sheet(
        item: Binding(
          get: { shown(git.pending.flatMap(\.preview)) },
          set: { if isActive, $0 == nil { git.pending = nil } })
      ) {
        GitPreviewSheet(git: git, pending: $0, client: client)
      }
      .alert(
        "Visor is working here",
        isPresented: Binding(
          get: { shown(git.pending)?.isAgents == true },
          set: { if isActive, !$0 { git.pending = nil } }),
        presenting: git.pending
      ) { pending in
        Button("Run anyway", role: .destructive) { Task { await git.confirm(pending, override: true, client) } }
        Button("Cancel", role: .cancel) {}
      } message: { _ in
        Text("Git waits until the agent stops, unless you run it now.")
      }
      .alert(
        "Git didn't do that",
        isPresented: Binding(
          get: { shown(git.failure) != nil },
          set: { if isActive, !$0 { git.failure = nil } })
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
  var title: String {
    let field = { (name: String) in json[name]?.string ?? "" }

    return switch kind {
    case .pull: "Pull"
    case .push: "Push to \(field("remote"))"
    case .rebase: "Rebase onto \(field("onto"))"
    case .merge: "Merge \(field("branch"))"
    case .discard: "Discard changes"
    case .branchCreate: "New branch \(field("name"))"
    case .branchDelete: "Delete \(field("name"))"
    case .continue: "Continue"
    case .abort: "Abort"
    default: kind.rawValue.capitalized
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

private struct GitCommitSheet: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  @Bindable var git: GitModel
  let client: VisorClient?
  @State private var pickingModel = false
  @FocusState private var typing: Bool

  private var staged: Int { git.status.value?.staged.count ?? 0 }

  private var chosenModel: ModelReference? { git.commitSettings.gitCommitModel }

  private var chosenModelLabel: String {
    guard let chosen = chosenModel else { return "Default model" }

    return app.catalog.models.first { $0.provider == chosen.provider && $0.id == chosen.modelId }?.shortName
      ?? chosen.modelId
  }

  private var errorMessage: String? { git.commitMessageError ?? git.commitSettings.failure }

  private var trimmedDraft: String {
    git.commitDraft.trimmingCharacters(in: .whitespacesAndNewlines)
  }

  private var canCommit: Bool {
    staged > 0 && !git.working && !git.generatingCommitMessage
      && !trimmedDraft.isEmpty && trimmedDraft.utf16.count <= ServerLimits.server.commitMessage
  }

  var body: some View {
    NavigationStack {
      VStack(alignment: .leading, spacing: 0) {
        if let error = errorMessage { errorBanner(error) }

        ZStack(alignment: .topLeading) {
          if git.commitDraft.isEmpty {
            Text("Commit message")
              .font(.body)
              .foregroundStyle(Palette.dim)
              .padding(.horizontal, 17)
              .padding(.top, 8)
              .allowsHitTesting(false)
          }

          TextEditor(text: $git.commitDraft)
            .font(.body)
            .scrollContentBackground(.hidden)
            .focused($typing)
            .disabled(git.generatingCommitMessage)
            .padding(.horizontal, 12)
            .accessibilityIdentifier("git-commit-message")
            .onChange(of: git.commitDraft) { _, next in
              let capped = Self.capped(next, maxUTF16: ServerLimits.server.commitMessage)

              if capped != next { git.commitDraft = capped }
            }
        }
      }
      .safeAreaInset(edge: .bottom, spacing: 0) { commitControls }
      .screenBackground()
      .navigationTitle("Commit")
      .navigationSubtitle("\(staged) staged \(staged == 1 ? "file" : "files")")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) { Button("Cancel", role: .cancel) { dismiss() } }
        ToolbarItem(placement: .confirmationAction) {
          Button("Commit") {
            let text = trimmedDraft

            dismiss()
            Task { await git.run(.commit(text), client) }
          }
          .buttonStyle(.glassProminent)
          .disabled(!canCommit)
          .accessibilityIdentifier("git-commit-submit")
        }
      }
      .sheet(isPresented: $pickingModel) {
        ModelPickerSheet(
          title: "Commit model", selected: chosenModel,
          useDefault: { Task { await git.commitSettings.save(client, remove: [.gitCommitModel]) } }
        ) { option in
          Task {
            await git.commitSettings.save(client, now: [.gitCommitModel: .string(ModelReference(option).rawValue)])
          }
        }
      }
      .task {
        async let settings: Void = git.commitSettings.load(client)
        async let models: Void = app.catalog.models.isEmpty ? app.catalog.load() : ()

        _ = await (settings, models)
      }
      .onAppear { typing = true }
      .onDisappear { git.cancelCommitMessageGeneration() }
    }
    .presentationDetents([.medium, .large])
  }

  private func errorBanner(_ message: String) -> some View {
    HStack(alignment: .top, spacing: 8) {
      Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(Palette.red)
      Text(message).font(.footnote).foregroundStyle(Palette.text)
      Spacer(minLength: 0)
      Button("Dismiss", systemImage: "xmark") {
        git.commitMessageError = nil
        git.commitSettings.failure = nil
      }
      .labelStyle(.iconOnly)
      .font(.caption.weight(.semibold))
      .foregroundStyle(Palette.dim)
    }
    .padding(.horizontal, 14)
    .padding(.vertical, 10)
    .background(Palette.panel, in: .rect(cornerRadius: 12))
    .padding(.horizontal, 16)
    .padding(.top, 10)
  }

  private var commitControls: some View {
    GlassEffectContainer {
      HStack(spacing: 8) {
        Button {
          if git.generatingCommitMessage {
            git.cancelCommitMessageGeneration()
          } else {
            git.generateCommitMessage(model: chosenModel, client)
          }
        } label: {
          HStack(spacing: 6) {
            if git.generatingCommitMessage {
              ProgressView().controlSize(.mini)
              Text("Cancel")
            } else {
              Image(systemName: "sparkles")
              Text("Generate")
            }
          }
        }
        .buttonStyle(.glass)
        .tint(git.generatingCommitMessage ? Palette.text : Palette.accent)
        .disabled(git.working || (!git.generatingCommitMessage && staged == 0))
        .accessibilityLabel(
          git.generatingCommitMessage ? "Cancel commit message generation" : "Generate commit message"
        )
        .accessibilityIdentifier("git-commit-generate")

        Button {
          pickingModel = true
        } label: {
          HStack(spacing: 6) {
            if let chosen = chosenModel {
              ProviderMark(provider: chosen.provider, size: 13)
              Text(chosenModelLabel).font(.mono(12)).lineLimit(1)
            } else {
              Image(systemName: "cpu")
              Text("Default model").lineLimit(1)
            }
            Image(systemName: "chevron.up.chevron.down").font(.caption2).foregroundStyle(Palette.dim)
          }
        }
        .buttonStyle(.glass)
        .disabled(git.working || git.generatingCommitMessage)
        .accessibilityLabel("Commit message model: \(chosenModelLabel)")
        .accessibilityIdentifier("git-commit-model")

        Spacer(minLength: 0)
      }
      .controlSize(.small)
      .padding(.horizontal, 16)
      .padding(.vertical, 10)
    }
  }

  private static func capped(_ text: String, maxUTF16 limit: Int) -> String {
    guard text.utf16.count > limit else { return text }

    var index = text.utf16.index(text.utf16.startIndex, offsetBy: limit)

    while index > text.utf16.startIndex, index.samePosition(in: text) == nil {
      index = text.utf16.index(before: index)
    }

    return String(text[..<(index.samePosition(in: text) ?? text.startIndex)])
  }
}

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
