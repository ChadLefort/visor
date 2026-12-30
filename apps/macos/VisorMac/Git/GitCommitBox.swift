import SwiftUI
import VisorKit

struct GitCommitBox: View {
  @Environment(AppModel.self) private var app
  @Bindable var git: GitModel
  let client: VisorClient?
  @FocusState private var focused: Bool
  @State private var pickingModel = false

  private static let tool: CGFloat = 32

  private var model: ModelReference? { git.commitSettings.gitCommitModel }

  var body: some View {
    let shape = RoundedRectangle(cornerRadius: 18, style: .continuous)

    VStack(alignment: .leading, spacing: Space.xs) {
      if let problem = git.commitMessageError ?? git.commitSettings.failure {
        Text(problem).font(.desk(.caption)).foregroundStyle(Palette.red).fixedSize(horizontal: false, vertical: true)
      }

      TextField("Commit message", text: $git.commitDraft, axis: .vertical)
        .textFieldStyle(.plain)
        .font(.desk(.row))
        .lineLimit(2...8)
        .focused($focused)
        .disabled(git.generatingCommitMessage)
        .padding(.horizontal, Space.xxs)
        .padding(.top, Space.xxs)
        .accessibilityIdentifier("git-commit-message")

      HStack(spacing: Space.xs) {
        generate
        modelMenu
        Spacer(minLength: 0)

        Button("Ask Visor", systemImage: "bubble.left") { Task { await git.askVisor(.commit, client) } }
          .buttonStyle(ToolbarButtonStyle(iconOnly: true, diameter: Self.tool))
          .disabled(git.status.value.map { $0.staged.isEmpty && $0.unstaged.isEmpty } ?? true)
          .hint("Ask Visor to commit")

        Button("Commit") { Task { await git.run(.commit(git.commitMessage), client) } }
          .buttonStyle(BoardButtonStyle(prominent: true))
          .fixedSize()
          .disabled(!git.canCommit)
          .accessibilityIdentifier("git-commit-submit")
      }
    }
    .padding(Space.sm)
    .controlGlass(in: shape)
    .vimFieldChrome(focused: focused, in: shape, multiline: true, badge: .topTrailing)
    .task {
      async let settings: Void = git.commitSettings.load(app.queries)
      async let models: Void = app.catalog.models.isEmpty ? app.catalog.load() : ()

      _ = await (settings, models)
    }
    .onDisappear { git.cancelCommitMessageGeneration() }
  }

  private var generate: some View {
    Button {
      if git.generatingCommitMessage {
        git.cancelCommitMessageGeneration()
      } else {
        git.generateCommitMessage(model: model, client)
      }
    } label: {
      if git.generatingCommitMessage {
        LoadingRing(size: .mini, tint: Palette.text)
      } else {
        Image(systemName: "sparkles")
      }
    }
    .buttonStyle(ToolbarButtonStyle(iconOnly: true, diameter: Self.tool))
    .disabled(git.working || (!git.generatingCommitMessage && (git.status.value?.staged.isEmpty ?? true)))
    .hint(git.generatingCommitMessage ? "Cancel commit message generation" : "Generate commit message")
  }

  private var modelMenu: some View {
    ViewThatFits(in: .horizontal) {
      modelMenu(named: true)
        .buttonStyle(.plain)
        .help(
          model.map { "Commit messages are written by \(name($0))" }
            ?? "Commit messages are written by the default model")

      modelMenu(named: false)
        .buttonStyle(ToolbarButtonStyle(iconOnly: true, diameter: Self.tool))
        .hint("Commit message model")
    }
  }

  private func modelMenu(named: Bool) -> some View {
    Button {
      pickingModel = true
    } label: {
      if named { modelChip } else { modelMark(size: 17) }
    }
    .disabled(git.working || git.generatingCommitMessage)
    .anchoredPopover(isPresented: $pickingModel, arrowEdge: .top) {
      ModelPopover(
        title: "Commit message model",
        context: .defaults,
        purpose: "For commit messages",
        current: app.catalog.option(for: model),
        selectedReference: model,
        pick: { option in
          Task {
            await git.commitSettings.save(app.queries, now: [.gitCommitModel: .string(ModelReference(option).rawValue)])
          }
        },
        unset: ModelUnset(name: "Same as new chats", chosen: model == nil) {
          Task { await git.commitSettings.save(app.queries, now: [.gitCommitModel: .null]) }
        }
      )
    }
  }

  private var modelChip: some View {
    HStack(spacing: Space.xxs + 2) {
      modelMark(size: 13)

      if let model {
        Text(name(model)).font(.mono(.caption)).lineLimit(1)
      } else {
        Text("Default model").lineLimit(1)
      }
    }
    .font(.desk(.caption))
    .chip()
  }

  @ViewBuilder
  private func modelMark(size: CGFloat) -> some View {
    if let model {
      ProviderMark(provider: model.provider, size: size)
    } else {
      Image(systemName: "cpu")
    }
  }

  private func name(_ model: ModelReference) -> String {
    app.catalog.option(for: model)?.shortName ?? model.modelId
  }
}
