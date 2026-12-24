import SwiftUI
import VisorKit

extension View {
  func gitPrompts(_ git: GitModel, client: VisorClient?, isActive: Bool = true) -> some View {
    modifier(GitPrompts(git: git, client: client, isActive: isActive))
  }
}

extension View {
  func gitBranchPrompts(
    _ git: GitModel, client: VisorClient?, naming: Binding<Bool>, deleting: Binding<Bool>
  )
    -> some View
  {
    choiceSheet(isPresented: naming) {
      InputSheet("New branch", placeholder: "Name", action: "Create") { name in
        Task { await git.ask(.createBranch(name, at: "HEAD"), client) }
      }
      .verbatimInput()
    }
    .choiceSheet(isPresented: deleting) { GitBranchPicker(git: git, client: client) }
  }
}

private struct GitPrompts: ViewModifier {
  @Bindable var git: GitModel
  let client: VisorClient?
  let isActive: Bool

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
        Sentences.shared.agentAsk.title,
        isPresented: Binding(
          get: { shown(git.pending)?.isAgents == true },
          set: { if isActive, !$0 { git.pending = nil } }),
        presenting: git.pending
      ) { pending in
        Button(Sentences.shared.agentAsk.confirm, role: .destructive) {
          Task { await git.confirm(pending, override: true, client) }
        }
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
      #if !os(macOS)
        .sheet(isPresented: showing(\.composingCommit)) { GitCommitSheet(git: git, client: client) }
      #endif
      #if !os(macOS)
        .gitBranchPrompts(git, client: client, naming: showing(\.namingBranch), deleting: showing(\.deletingBranch))
      #endif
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
    #if os(macOS)
      desk
    #else
      phone
    #endif
  }

  #if os(macOS)
    private var desk: some View {
      let (preview, action) = (pending.preview, pending.pending.action)
      let instead = preview.refused == nil ? nil : preview.alternatives.first
      let risky = !preview.lost.isEmpty

      return DeskSheet("\(action.verb)?") {
        SheetScroll {
          Text(preview.summary).fixedSize(horizontal: false, vertical: true)

          if let refused = preview.refused {
            Text(refused).foregroundStyle(Palette.muted).fixedSize(horizontal: false, vertical: true)
          }

          list("It carries", preview.details)
          list("It would lose", preview.lost)
          list("It would stop on", preview.conflicts)

          if !preview.undoable, preview.refused == nil {
            Text("This can't be undone.").foregroundStyle(Palette.muted)
          }

          ForEach(preview.alternatives.filter { $0 != instead }, id: \.self) { other in
            Button(other.label) { run(other) }.buttonStyle(BoardButtonStyle())
          }
        }
      } actions: {
        Button("Cancel") { dismiss() }
        Button(instead?.label ?? action.verb, role: risky ? .destructive : nil) {
          if let instead { run(instead) } else { Task { await git.confirm(pending.pending, client) } }
        }
        .buttonStyle(BoardButtonStyle(prominent: !risky))
        .keyboardShortcut(risky ? nil : .defaultAction)
        .disabled(preview.refused != nil && instead == nil)
        .accessibilityIdentifier("git-confirm")
      }
    }

    @ViewBuilder
    private func list(_ label: String, _ items: [String]?) -> some View {
      if let items, !items.isEmpty {
        SheetField(label: label) {
          VStack(alignment: .leading, spacing: Space.xxs) {
            ForEach(items, id: \.self) { item in
              Text(item)
                .font(Self.isCode(item) ? .mono(12.5) : .system(size: 13))
                .foregroundStyle(Palette.muted)
                .fixedSize(horizontal: false, vertical: true)
                .textSelection(.enabled)
            }
          }
        }
      }
    }

    private static func isCode(_ item: String) -> Bool {
      !item.contains(where: \.isWhitespace) || item.firstMatch(of: #/^[a-f0-9]{7,} /#) != nil
    }

    private func run(_ alternative: GitPreview.Alternative) {
      dismiss()
      Task { await git.ask(alternative.action, client) }
    }
  #else
    private var phone: some View {
      NavigationStack {
        sections
          .listScreen()
          .navigationTitle(pending.pending.action.title)
          .inlineBarTitle()
          .toolbar {
            ToolbarItem(placement: .cancellationAction) { Button("Cancel", role: .cancel) { dismiss() } }
            ToolbarItem(placement: .confirmationAction) { confirm }
          }
      }
      .drawer()
    }

    private var confirm: some View {
      let preview = pending.preview

      return Button(preview.lost.isEmpty ? "Run" : "Throw away", role: preview.lost.isEmpty ? nil : .destructive) {
        Task { await git.confirm(pending.pending, client) }
      }
      .disabled(preview.refused != nil)
      .accessibilityIdentifier("git-confirm")
    }

    private var sections: some View {
      let preview = pending.preview

      return List {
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
    }
  #endif
}

#if !os(macOS)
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

    var body: some View {
      NavigationStack {
        VStack(alignment: .leading, spacing: 0) {
          if let error = errorMessage { errorBanner(error).padding(.horizontal, 16).padding(.top, 10) }

          editor
        }
        .safeAreaInset(edge: .bottom, spacing: 0) { commitControls }
        .screenBackground()
        .navigationTitle("Commit")
        .navigationSubtitle("\(staged) staged \(staged == 1 ? "file" : "files")")
        .inlineBarTitle()
        .toolbar {
          ToolbarItem(placement: .cancellationAction) { Button("Cancel", role: .cancel) { dismiss() } }
          ToolbarItem(placement: .confirmationAction) { commitButton.glassButton(prominent: true) }
        }
        .sheet(isPresented: $pickingModel) { modelPicker }
      }
      .drawer()
      .task {
        async let settings: Void = git.commitSettings.load(app.queries)
        async let models: Void = app.catalog.models.isEmpty ? app.catalog.load() : ()

        _ = await (settings, models)
      }
      .onAppear { typing = true }
      .onDisappear { git.cancelCommitMessageGeneration() }
    }

    private var editor: some View {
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
      }
    }

    private var commitButton: some View {
      Button("Commit") {
        let text = git.commitMessage

        dismiss()
        Task { await git.run(.commit(text), client) }
      }
      .disabled(!git.canCommit)
      .accessibilityIdentifier("git-commit-submit")
    }

    private var modelPicker: some View {
      ModelPickerSheet(
        title: "Commit model", selected: chosenModel,
        useDefault: { Task { await git.commitSettings.save(app.queries, remove: [.gitCommitModel]) } },
        pickModel: { option in
          Task {
            await git.commitSettings.save(app.queries, now: [.gitCommitModel: .string(ModelReference(option).rawValue)])
          }
        }
      )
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
        .hint("Dismiss")
        .font(.caption.weight(.semibold))
        .foregroundStyle(Palette.dim)
      }
      .padding(.horizontal, 14)
      .padding(.vertical, 10)
      .background(Palette.panel, in: .rect(cornerRadius: 12))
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
                LoadingRing(size: .mini, tint: Palette.text)
                Text("Cancel")
              } else {
                Image(systemName: "sparkles")
                Text("Generate")
              }
            }
          }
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
          .disabled(git.working || git.generatingCommitMessage)
          .accessibilityLabel("Commit message model: \(chosenModelLabel)")
          .accessibilityIdentifier("git-commit-model")

          Spacer(minLength: 0)
        }
        .glassButton()
        .controlSize(.small)
        .padding(.horizontal, 16)
        .padding(.vertical, 10)
      }
    }
  }

#endif

private struct GitBranchPicker: View {
  @Environment(\.dismiss) private var dismiss
  let git: GitModel
  let client: VisorClient?
  @State private var branches: [GitRef] = []
  @State private var cursor: String?
  @State private var ended = false
  @State private var problem: String?
  #if os(macOS)
    @State private var highlighted: String?
  #endif

  var body: some View {
    #if os(macOS)
      popover.task { await more() }
    #else
      NavigationStack {
        list
          .navigationTitle("Delete a branch")
          .inlineBarTitle()
          .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel", role: .cancel) { dismiss() } } }
      }
      .task { await more() }
    #endif
  }

  #if os(macOS)
    private static let moreRow = "more"

    private var popover: some View {
      let more = !ended && !branches.isEmpty

      return PopoverPanel(width: PopoverWidth.rich) {
        PopoverHeading("Delete a branch")

        if let problem { PopoverNote("Can't read the branches: \(problem)") }

        ForEach(branches) { branch in
          PopoverRow(
            branch.name, detail: branch.current == true ? "Checked out here" : branch.worktree,
            highlighted: highlighted == branch.name
          ) {
            delete(branch.name)
          }
          .disabled(!Self.deletable(branch))
          .opacity(Self.deletable(branch) ? 1 : 0.5)
        }

        if more { PopoverRow("Show more", highlighted: highlighted == Self.moreRow) { showMore() } }
      }
      .popoverKeys(
        branches.filter(Self.deletable).map(\.name) + (more ? [Self.moreRow] : []), highlighted: $highlighted
      ) {
        if $0 == Self.moreRow { showMore() } else { delete($0) }
      }
    }

    private func showMore() { Task { await more() } }
  #else
    private var list: some View {
      List {
        ForEach(branches) { branch in
          Button {
            delete(branch.name)
          } label: {
            HStack {
              Text(branch.name).font(.mono(14)).foregroundStyle(Palette.text).lineLimit(1)
              Spacer()
              if let worktree = branch.worktree {
                Text(worktree).font(.caption).foregroundStyle(Palette.dim).lineLimit(1).truncationMode(.head)
              }
            }
          }
          .disabled(!Self.deletable(branch))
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
    }
  #endif

  private static func deletable(_ branch: GitRef) -> Bool { branch.current != true && branch.worktree == nil }

  private func delete(_ branch: String) {
    dismiss()
    Task { await git.ask(.deleteBranch(branch), client) }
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
    .controlGlass(in: .capsule, interactive: false)
    .padding(.horizontal, 16)
    .accessibilityElement(children: .combine)
    .accessibilityIdentifier("git-undo")
  }
}
