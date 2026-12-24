import SwiftUI
import VisorKit

struct FailedHandOff: View {
  @Environment(AppModel.self) private var app
  @Environment(ConversationModel.self) private var model
  let handOff: HandOff
  @State private var retrying = false

  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      Label(handOff.trouble, systemImage: "exclamationmark.circle")
        .foregroundStyle(Palette.red)
        .fixedSize(horizontal: false, vertical: true)

      HStack(spacing: 16) {
        Button("Try again") { retry() }

        if handOff.askedForModel {
          Button("Use \(handOff.instanceName)'s default model") { retry(withoutModel: true) }
        }
      }
      .buttonStyle(.borderless)
      .foregroundStyle(Palette.accent)
      .disabled(retrying)
    }
    .font(.footnote)
    .padding(12)
    .panel(radius: 12)
    .frame(maxWidth: .infinity, alignment: .trailing)
  }

  private func retry(withoutModel: Bool = false) {
    guard let client = model.client else { return }

    retrying = true

    Task {
      await app.attempt("Couldn't retry on \(handOff.instanceName)", on: client) {
        try await $0.retry(handOff, of: model.key, withoutModel: withoutModel)
      }
      retrying = false
    }
  }
}
