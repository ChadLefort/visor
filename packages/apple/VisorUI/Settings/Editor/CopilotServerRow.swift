import SwiftUI
import VisorKit

struct CopilotServerRow: View {
  @Environment(AppModel.self) private var app
  let model: CopilotServerModel

  #if os(macOS)
    private static let caption = Font.desk(.caption)
    private static let note = Palette.dim
  #else
    private static let caption = Font.footnote
    private static let note = Palette.muted
  #endif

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
    VStack(alignment: .leading, spacing: 8) {
      HStack {
        Text("Downloading Copilot’s language server…").foregroundStyle(Palette.text)
        Spacer(minLength: 16)

        if let total = model.status?.total, total > 0 {
          Text("\(megabytes(model.status?.received ?? 0)) of \(megabytes(total)) MB")
            .font(Self.caption)
            .foregroundStyle(Palette.dim)
            .monospacedDigit()
        }
      }

      if let total = model.status?.total, total > 0 {
        ProgressView(value: model.status?.received ?? 0, total: total).tint(Palette.accent)
      } else {
        LoadingRing(size: .small)
      }
    }
  }

  private var removeRow: some View {
    HStack(spacing: 16) {
      VStack(alignment: .leading, spacing: 3) {
        Text("Copilot language server · 140 MB").foregroundStyle(Palette.text)

        if let removeError = model.removeError {
          Text(removeError).font(Self.caption).foregroundStyle(Palette.red)
        }
      }

      Spacer(minLength: 16)

      Button("Remove", systemImage: "trash", role: .destructive) { model.remove(client: app.client) }
        .modifier(CopilotButtonStyle())
        .disabled(model.removing)
    }
  }

  private var downloadRow: some View {
    HStack(spacing: 16) {
      VStack(alignment: .leading, spacing: 3) {
        Text("Copilot language server").foregroundStyle(Palette.text)
        Text(model.status?.error ?? "From GitHub, about 100 MB.")
          .font(Self.caption)
          .foregroundStyle(model.status?.error == nil ? Self.note : Palette.red)
      }

      Spacer(minLength: 16)

      Button(
        model.status?.error == nil ? "Download Copilot" : "Try the download again",
        systemImage: "arrow.down.circle"
      ) {
        model.download(client: app.client)
      }
      .modifier(CopilotButtonStyle())
    }
  }

  private func megabytes(_ bytes: Double) -> Int {
    Int((bytes / 1_000_000).rounded())
  }
}

private struct CopilotButtonStyle: ViewModifier {
  func body(content: Content) -> some View {
    #if os(macOS)
      content.buttonStyle(BoardButtonStyle())
    #else
      content.labelStyle(.titleOnly).buttonStyle(.bordered)
    #endif
  }
}
