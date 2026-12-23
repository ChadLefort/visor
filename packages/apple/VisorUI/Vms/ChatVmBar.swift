import SwiftUI
import VisorKit

struct ChatVmBar: View {
  let model: ConversationModel

  var body: some View {
    switch model.vmNotice {
    case .stopped:
      HStack(spacing: 12) {
        VmWordsLabel(text: VmWords.shared.stopped)

        Button(model.vm.starting ? VmWords.shared.starting : VmWords.shared.start) { model.startVm() }
          .composerBarAction()
          .disabled(model.vm.starting)
      }
      .composerBar()
    case .step(let step):
      if let words = VmState.step(step).words { VmWordsLabel(text: words).composerBar() }
    case nil:
      EmptyView()
    }
  }
}

struct StartingChatBar: View {
  let model: ConversationModel
  let ticket: Ticket
  let starting: Ticket.Starting
  @Environment(\.dismiss) private var dismiss
  @State private var prompt: ConversationPrompt?

  var body: some View {
    if let error = starting.error {
      VStack(alignment: .leading, spacing: 12) {
        Label(error, systemImage: "exclamationmark.triangle")
          .foregroundStyle(Palette.red)
          .textSelection(.enabled)
          .frame(maxWidth: .infinity, alignment: .leading)

        HStack(spacing: 16) {
          Button("Try again") { model.startVm() }
            .composerBarAction()
            .disabled(model.vm.starting)

          Button(VmWords.shared.removeChat) { prompt = .remove }
            .buttonStyle(.plain)
            .foregroundStyle(Palette.muted)
        }
      }
      .composerBar()
      .conversationPrompts(ticket, prompt: $prompt, removed: { dismiss() })
    } else if let words = ticket.vmState?.words {
      VmWordsLabel(text: words).composerBar()
    }
  }
}

private struct VmWordsLabel: View {
  let text: String

  var body: some View {
    Label(text, systemImage: WorkspaceRuntime.vm.symbol)
      .foregroundStyle(Palette.text)
      .frame(maxWidth: .infinity, alignment: .leading)
      .fixedSize(horizontal: false, vertical: true)
      .accessibilityAddTraits(.updatesFrequently)
  }
}

struct ChatVmFollower: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dynamicTypeSize) private var typeSize
  let model: ConversationModel

  var body: some View {
    let known = model.instance == nil ? app.conversation(model.key) : nil

    Color.clear
      .onChange(of: known, initial: true) { was, _ in
        model.learn(from: app)

        if was?.starting != nil, model.starting == nil { Task { await model.start(app, typeSize: typeSize) } }
      }
  }
}
