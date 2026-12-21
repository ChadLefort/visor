import SwiftUI
import VisorKit

struct PhoneVmFetchRow: View {
  @Environment(AppModel.self) private var app
  let vm: Vm
  let git: GitModel
  let client: VisorClient?
  @State private var fetching = false
  @State private var fetched: VmFetchResult?

  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      HStack(spacing: 8) {
        Image(systemName: "server.rack")
          .font(.subheadline)
          .foregroundStyle(Palette.muted)
        Text(vm.name)
          .font(.mono(13, weight: .medium))
          .foregroundStyle(Palette.text)
          .lineLimit(1)
        Spacer()
        Button {
          fetch()
        } label: {
          HStack(spacing: 5) {
            if fetching {
              ProgressView().controlSize(.mini)
            } else {
              Image(systemName: "arrow.down.circle")
            }
            Text(fetching ? "Fetching..." : "Fetch from VM")
          }
          .font(.footnote.weight(.semibold))
        }
        .buttonStyle(.bordered)
        .disabled(fetching || !vm.running)
      }

      if let fetched {
        VStack(alignment: .leading, spacing: 4) {
          HStack {
            Text(
              fetched.branches.isEmpty
                ? "No branches fetched"
                : "Fetched \(fetched.branches.count) \(fetched.branches.count == 1 ? "branch" : "branches")"
            )
            .font(.caption.weight(.medium))
            .foregroundStyle(Palette.muted)
            Spacer()
            Button("Clear", systemImage: "xmark") { self.fetched = nil }
              .labelStyle(.iconOnly)
              .font(.caption2)
              .foregroundStyle(Palette.dim)
              .buttonStyle(.plain)
          }

          ForEach(fetched.branches) { branch in
            HStack(spacing: 6) {
              Image(systemName: "arrow.triangle.branch")
                .font(.caption2)
                .foregroundStyle(Palette.accent)
              Text(branch.name)
                .font(.mono(12))
                .foregroundStyle(Palette.text)
                .lineLimit(1)
                .truncationMode(.middle)
            }
          }
        }
        .padding(8)
        .background(Palette.panelDark, in: .rect(cornerRadius: 8))
      }
    }
  }

  private func fetch() {
    guard !fetching else { return }

    fetching = true

    Task {
      defer { fetching = false }

      if let result = await app.attempt("Couldn't fetch from \(vm.name)", VmsService.fetch(vm.folder)) {
        fetched = result
        await git.reload(client.map { app.queries(for: $0) })
      }
    }
  }
}
