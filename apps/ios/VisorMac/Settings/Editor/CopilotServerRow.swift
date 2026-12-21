import SwiftUI
import VisorKit

struct CopilotServerRow: View {
  @Environment(AppModel.self) private var app
  let model: CopilotServerModel

  private static let downloadSize = "about 100 MB"
  private static let installedSize = "140 MB"

  var body: some View {
    if model.shownState == .downloading {
      downloadingRow
    } else if model.shownState == .ready, model.status?.downloaded == true {
      removeRow
    } else {
      downloadRow
    }
  }

  private var downloadingRow: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      HStack {
        Text("Downloading Copilot’s language server…").foregroundStyle(Palette.text)
        Spacer(minLength: Space.md)

        if let total = model.status?.total, total > 0 {
          Text("\(megabytes(model.status?.received ?? 0)) of \(megabytes(total)) MB")
            .font(.system(size: 12.5))
            .foregroundStyle(Palette.dim)
            .monospacedDigit()
        }
      }

      if let total = model.status?.total, total > 0 {
        ProgressView(value: model.status?.received ?? 0, total: total).tint(Palette.accent)
      } else {
        ProgressView().controlSize(.small)
      }
    }
  }

  private var removeRow: some View {
    HStack(spacing: Space.md) {
      VStack(alignment: .leading, spacing: 3) {
        Text("Copilot language server · \(Self.installedSize)").foregroundStyle(Palette.text)

        if let removeError = model.removeError {
          Text(removeError).font(.system(size: 12.5)).foregroundStyle(Palette.red)
        }
      }

      Spacer(minLength: Space.md)

      Button("Remove", systemImage: "trash", role: .destructive) { model.remove(client: app.client) }
        .buttonStyle(BoardButtonStyle())
        .disabled(model.removing)
    }
  }

  private var downloadRow: some View {
    HStack(spacing: Space.md) {
      VStack(alignment: .leading, spacing: 3) {
        Text("Copilot language server").foregroundStyle(Palette.text)
        Text(model.status?.error ?? "From GitHub, \(Self.downloadSize).")
          .font(.system(size: 12.5))
          .foregroundStyle(model.status?.error == nil ? Palette.dim : Palette.red)
      }

      Spacer(minLength: Space.md)

      Button(
        model.status?.error == nil ? "Download Copilot" : "Try the download again",
        systemImage: "arrow.down.circle"
      ) {
        model.download(client: app.client)
      }
      .buttonStyle(BoardButtonStyle())
    }
  }

  private func megabytes(_ bytes: Double) -> Int {
    Int((bytes / 1_000_000).rounded())
  }
}
