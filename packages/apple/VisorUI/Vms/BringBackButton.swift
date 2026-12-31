import SwiftUI
import VisorKit

struct BringBackButton: View {
  @Environment(AppModel.self) private var app
  let vm: Vm
  let done: (Toast?) async -> Void
  @State private var bringing = false

  var body: some View {
    Button(
      bringing ? VmWords.shared.bringingBack : VmWords.shared.bringBack, systemImage: "arrow.down", action: bringBack
    )
    .disabled(bringing)
  }

  private func bringBack() {
    bringing = true

    Task {
      defer { bringing = false }

      let brought = await app.attempt(VmWords.shared.bringBackFailed, VmsService.bringBack(vm.folder))

      await done(brought.map { Toast(message: $0.message, detail: $0.detail) })
    }
  }
}

struct ChatCommitsBar: View {
  @Environment(AppModel.self) private var app
  let model: ConversationModel
  let git: GitModel

  private var vm: Vm? {
    guard model.instance == nil, let ticket = model.ticket, ticket.isChat, let folder = ticket.vm else { return nil }

    return app.queries[VmsService.list].value?.first { $0.clone && $0.folder == folder }
  }

  // oxlint-disable-next-line visor/comments -- SwiftUI never starts a task on a Group that holds nothing, so a stack that's always there loads the VMs
  var body: some View {
    VStack(spacing: 0) {
      if let vm {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
          Text(VmWords.shared.commitsStay).foregroundStyle(Palette.muted).lineLimit(1)
          Spacer(minLength: 0)
          BringBackButton(vm: vm) { toast in
            git.done = toast.map { .init(toast: $0) }
            await git.reload(model.client.map { app.queries(for: $0) })
          }
          #if os(macOS)
            .buttonStyle(BoardButtonStyle(small: true))
          #else
            .buttonStyle(.bordered)
          #endif
        }
        .font(.footnote)
        #if os(macOS)
          .padding(.vertical, Space.xs)
        #endif
      }
    }
    .task(id: model.ticket?.vm) {
      if model.instance == nil, model.ticket?.vm != nil { await app.queries[VmsService.list].watch() }
    }
  }
}
