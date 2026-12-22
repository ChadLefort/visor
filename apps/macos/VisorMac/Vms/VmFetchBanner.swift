import SwiftUI
import VisorKit

struct VmFetchBanner: View {
  @Environment(AppModel.self) private var app
  let folder: String
  let git: GitModel
  let client: VisorClient?
  @State private var fetching = false
  @State private var fetched: VmFetchResult?

  private var vms: Cached<[Vm]> { app.queries[VmsService.list] }
  private var vm: Vm? { vms.value?.first { $0.folder == folder } }

  var body: some View {
    Group {
      if let vm, vm.clone {
        VStack(alignment: .leading, spacing: Space.xs) {
          HStack(spacing: Space.xs) {
            Image(systemName: "server.rack")
              .font(.system(size: 12))
              .foregroundStyle(Palette.muted)

            Text(vm.name)
              .font(.mono(12))
              .foregroundStyle(Palette.text)
              .lineLimit(1)

            Spacer(minLength: Space.xs)

            Button {
              fetch(vm)
            } label: {
              HStack(spacing: Space.xxs) {
                if fetching {
                  LoadingRing(size: .mini, tint: Palette.text)
                } else {
                  Image(systemName: "arrow.down.circle").font(.system(size: 12))
                }

                Text(fetching ? "Fetching…" : "Fetch from VM")
              }
            }
            .buttonStyle(BoardButtonStyle(small: true))
            .disabled(fetching || !vm.running)
            .help(vm.running ? "Fetch branches from \(vm.name)" : "Start \(vm.name) before fetching")
          }

          if let fetched {
            VStack(alignment: .leading, spacing: 4) {
              HStack {
                Text(
                  fetched.branches.isEmpty
                    ? "No branches fetched"
                    : "Fetched \(fetched.branches.count) \(fetched.branches.count == 1 ? "branch" : "branches")"
                )
                .font(.system(size: 11.5, weight: .medium))
                .foregroundStyle(Palette.muted)

                Spacer()

                Button("Clear", systemImage: "xmark") { self.fetched = nil }
                  .labelStyle(.iconOnly)
                  .font(.system(size: 10))
                  .foregroundStyle(Palette.dim)
                  .buttonStyle(.plain)
              }

              ForEach(fetched.branches) { branch in
                HStack(spacing: Space.xs) {
                  Image(systemName: "arrow.triangle.branch")
                    .font(.system(size: 11))
                    .foregroundStyle(Palette.accent)
                  Text(branch.name)
                    .font(.mono(12))
                    .foregroundStyle(Palette.text)
                    .lineLimit(1)
                    .truncationMode(.middle)
                }
              }
            }
            .padding(Space.xs)
            .background(Palette.text.opacity(0.04), in: RoundedRectangle(cornerRadius: 8, style: .continuous))
          }
        }
        .padding(.vertical, Space.xs)

        SidebarDivider()
      }
    }
    .task(id: folder) { await vms.load() }
  }

  private func fetch(_ vm: Vm) {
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
