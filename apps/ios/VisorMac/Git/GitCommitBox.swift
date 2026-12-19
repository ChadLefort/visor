import SwiftUI
import VisorKit

struct GitCommitBox: View {
  @Environment(AppModel.self) private var app
  @Bindable var git: GitModel
  let client: VisorClient?

  private var model: ModelReference? { git.commitSettings.gitCommitModel }

  var body: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      if let problem = git.commitMessageError ?? git.commitSettings.failure {
        Text(problem).font(.system(size: 12)).foregroundStyle(Palette.red).fixedSize(horizontal: false, vertical: true)
      }

      TextField("Commit message", text: $git.commitDraft, axis: .vertical)
        .textFieldStyle(.plain)
        .font(.system(size: 13.5))
        .lineLimit(2...8)
        .disabled(git.generatingCommitMessage)
        .padding(.horizontal, Space.xxs)
        .padding(.top, Space.xxs)
        .accessibilityIdentifier("git-commit-message")

      HStack(spacing: Space.xs) {
        generate
        modelMenu
        Spacer(minLength: 0)

        Button("Ask Visor", systemImage: "bubble.left") { Task { await git.askVisor(.commit, client) } }
          .buttonStyle(ToolbarButtonStyle(iconOnly: true))
          .disabled(git.status.value.map { $0.staged.isEmpty && $0.unstaged.isEmpty } ?? true)
          .help("Ask Visor to commit")

        Button("Commit") { Task { await git.run(.commit(git.commitMessage), client) } }
          .buttonStyle(BoardButtonStyle(prominent: true))
          .fixedSize()
          .disabled(!git.canCommit)
          .accessibilityIdentifier("git-commit-submit")
      }
    }
    .padding(Space.sm)
    .controlGlass(in: RoundedRectangle(cornerRadius: 18, style: .continuous))
    .task {
      async let settings: Void = git.commitSettings.load(client)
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
    .buttonStyle(ToolbarButtonStyle(iconOnly: true))
    .disabled(git.working || (!git.generatingCommitMessage && (git.status.value?.staged.isEmpty ?? true)))
    .help(git.generatingCommitMessage ? "Stop writing the message" : "Write the message from the staged changes")
    .accessibilityLabel(git.generatingCommitMessage ? "Cancel commit message generation" : "Generate commit message")
  }

  private var modelMenu: some View {
    Menu {
      Button("Default model") { Task { await git.commitSettings.save(client, remove: [.gitCommitModel]) } }

      Divider()

      ForEach(app.catalog.models) { option in
        Button(option.shortName) {
          Task {
            await git.commitSettings.save(client, now: [.gitCommitModel: .string(ModelReference(option).rawValue)])
          }
        }
      }
    } label: {
      ViewThatFits(in: .horizontal) {
        modelLabel(named: true)
        modelLabel(named: false)
      }
    }
    .menuStyle(.button)
    .buttonStyle(.plain)
    .menuIndicator(.hidden)
    .disabled(git.working || git.generatingCommitMessage)
    .help(
      model.map { "Commit messages are written by \(name($0))" } ?? "Commit messages are written by the default model")
  }

  private func modelLabel(named: Bool) -> some View {
    HStack(spacing: Space.xxs + 2) {
      if let model {
        ProviderMark(provider: model.provider, size: 13)

        if named { Text(name(model)).font(.mono(12)).lineLimit(1) }
      } else {
        Image(systemName: "cpu")

        if named { Text("Default model").lineLimit(1) }
      }
    }
    .font(.system(size: 12.5))
    .chip()
  }

  private func name(_ model: ModelReference) -> String {
    app.catalog.models.first { $0.provider == model.provider && $0.id == model.modelId }?.shortName ?? model.modelId
  }
}
