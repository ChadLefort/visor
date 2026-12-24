import SwiftUI
import VisorKit

struct ModelUnavailableNote: View {
  @Environment(AppModel.self) private var app
  let model: ModelReference
  let mark: ModelMark
  @State private var retrying = false

  private var name: String { app.catalog.option(for: model)?.name ?? model.modelId }

  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      Label {
        Text("\(name) is unavailable: \(mark.reason). Pick another model.")
          .fixedSize(horizontal: false, vertical: true)
      } icon: {
        Image(systemName: "exclamationmark.triangle")
      }
      .foregroundStyle(Palette.yellow)

      if mark.kind == .refused {
        Button("Try it again") { Task { await retry() } }
          .buttonStyle(.borderless)
          .foregroundStyle(Palette.accent)
          .disabled(retrying)
      }
    }
    .font(.footnote)
    .frame(maxWidth: .infinity, alignment: .leading)
  }

  private func retry() async {
    retrying = true

    defer { retrying = false }

    let cleared: Void? = await app.attempt("Couldn't clear \(name)") { try await $0.retry(model) }

    guard cleared != nil else { return }

    await app.live.refresh()
    await app.catalog.load()
  }
}

extension AppModel {
  func unavailable(_ model: ModelReference) -> ModelMark? {
    ModelMark.unavailable(model, marks: dashboard?.modelMarks ?? [], runnable: catalog.runnable)
  }
}
