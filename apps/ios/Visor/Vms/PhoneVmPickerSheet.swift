import SwiftUI
import VisorKit

struct PhoneVmPickerSheet: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  let selected: String?
  let onChoose: (String?) -> Void
  @State private var newName = ""
  @State private var creating = false

  private var vms: Cached<[Vm]> { app.queries[VmsService.list] }

  var body: some View {
    NavigationStack {
      SettingsList {
        Section {
          Button {
            choose(nil)
          } label: {
            HStack(spacing: 12) {
              RowIcon(symbol: "plus.rectangle.on.rectangle")
              VStack(alignment: .leading, spacing: 2) {
                Text("Its own VM").foregroundStyle(Palette.text)
                Text("Made for this worktree").font(.footnote).foregroundStyle(Palette.muted)
              }
              Spacer()
              if selected == nil {
                Image(systemName: "checkmark").foregroundStyle(Palette.accent)
              }
            }
          }
        }
        .listRowBackground(Palette.panel)

        if let items = vms.value, !items.isEmpty {
          Section("Existing VMs") {
            ForEach(items) { vm in
              Button {
                choose(vm.folder)
              } label: {
                HStack(spacing: 12) {
                  Circle()
                    .fill(vm.running ? Palette.green : Palette.dim)
                    .frame(width: 8, height: 8)
                    .frame(width: 24)
                  VStack(alignment: .leading, spacing: 2) {
                    Text(vm.folderName).font(.mono(14)).foregroundStyle(Palette.text)
                    Text("\(vm.running ? "Running" : "Stopped") · \(vm.networkLabel)")
                      .font(.footnote)
                      .foregroundStyle(Palette.muted)
                  }
                  Spacer()
                  if selected == vm.folder {
                    Image(systemName: "checkmark").foregroundStyle(Palette.accent)
                  }
                }
              }
            }
          }
          .listRowBackground(Palette.panel)
        }

        Section("New VM") {
          TextField("new-vm-name", text: $newName)
            .font(.mono(14))
            .textInputAutocapitalization(.never)
            .autocorrectionDisabled()
            .disabled(creating)
            .onSubmit { create() }

          Button {
            create()
          } label: {
            HStack {
              Text(creating ? "Creating..." : "Create and select")
              if creating {
                Spacer()
                ProgressView().controlSize(.small)
              }
            }
          }
          .disabled(creating || newName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
        }
        .listRowBackground(Palette.panel)
      }
      .navigationTitle("Choose VM")
      .inlineBarTitle()
      .barItems {
        ToolbarItem(placement: .barClose) {
          Button("Close", systemImage: "xmark") { dismiss() }
        }
      }
      .task { await vms.load() }
    }
    .drawer()
  }

  private func choose(_ folder: String?) {
    onChoose(folder)
    dismiss()
  }

  private func create() {
    let trimmed = newName.trimmingCharacters(in: .whitespacesAndNewlines)

    guard !trimmed.isEmpty, !creating else { return }

    creating = true

    Task {
      defer { creating = false }

      if let created = await app.attempt("Couldn't create the VM", VmsService.create(name: trimmed)) {
        newName = ""
        choose(created.folder)
      }
    }
  }
}
