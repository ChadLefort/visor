import SwiftUI
import VisorKit

struct BringBackButton: View {
  @Environment(AppModel.self) private var app
  let vm: Vm
  var done: () async -> Void = {}
  @State private var bringing = false
  @State private var brought: VmBroughtBack?

  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      Button(
        bringing ? VmWords.shared.bringingBack : VmWords.shared.bringBack, systemImage: "arrow.down", action: bringBack
      )
      .disabled(bringing)

      if let brought {
        VStack(alignment: .leading, spacing: 2) {
          Text(brought.message).foregroundStyle(Palette.text)
          if let detail = brought.detail { Text(detail).foregroundStyle(Palette.muted) }
        }
        .font(.footnote)
        .textSelection(.enabled)
        .fixedSize(horizontal: false, vertical: true)
      }
    }
  }

  private func bringBack() {
    bringing = true
    brought = nil

    Task {
      defer { bringing = false }

      brought = await app.attempt(VmWords.shared.bringBackFailed, VmsService.bringBack(vm.folder))
      await done()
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

  var body: some View {
    Group {
      if let vm {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
          Text(VmWords.shared.commitsStay).foregroundStyle(Palette.muted)
          Spacer(minLength: 0)
          BringBackButton(vm: vm) { await git.reload(model.client.map { app.queries(for: $0) }) }
            #if os(macOS)
              .buttonStyle(BoardButtonStyle(small: true))
            #else
              .buttonStyle(.bordered)
            #endif
        }
        .font(.footnote)
      }
    }
    .task(id: model.ticket?.vm) {
      if model.instance == nil, model.ticket?.vm != nil { await app.queries[VmsService.list].watch() }
    }
  }
}
